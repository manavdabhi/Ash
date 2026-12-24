// Presentation state of the overlay: which shape the pill is in, which module
// the card shows, the banner on screen, and drag/cursor info.

import { create } from "zustand";
import type { Banner } from "@/bindings/Banner";
import type { Zone } from "@/overlay/dock";

export type Mode = "collapsed" | "hover" | "expanded" | "banner" | "catch" | "hud" | "permit";
export type ModuleId =
  | "home"
  | "claude"
  | "media"
  | "ask"
  | "focus"
  | "inbox"
  | "calendar"
  | "shelf"
  | "clips"
  | "notes"
  | "activity"
  | "devices"
  | "system";
export const MODULES: ModuleId[] = ["home", "claude", "media", "ask", "focus", "inbox", "calendar", "shelf", "clips", "notes", "activity", "devices", "system"];

export interface ShownBanner extends Banner {
  id: number;
}

export interface UiState {
  mode: Mode;
  module: ModuleId;
  /** Direction of the last module change, for the pager slide. */
  direction: 1 | -1;
  /** Being slid by hand: how far, and where letting go would leave it. */
  slide: { dy: number; zone: Zone } | null;
  /** Tucked away, but peeking out because the cursor rests at its place. */
  peek: boolean;
  /** Choosing a look for the Home card. */
  choosingLook: boolean;
  /** Text waiting to be put in the Ask bar. */
  askDraft: string | null;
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
  module: "home",
  direction: 1,
  slide: null,
  peek: false,
  choosingLook: false,
  askDraft: null,
  inside: false,
  cursor: null,
  banner: null,
  drag: null,
  timerDraft: null,
  cardHeights: {},
  set: (patch) => set(patch),
}));
