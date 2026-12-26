// Presentation state of the overlay: which shape the pill is in, which module
// the card shows, the banner on screen, and drag/cursor info.

import { create } from "zustand";
import type { Banner } from "@/bindings/Banner";
import type { NotifItem } from "@/bindings/NotifItem";
import type { Zone } from "@/overlay/dock";
import { WINDOW_H, WINDOW_W } from "@/overlay/layout";

export type Mode = "collapsed" | "hover" | "expanded" | "banner" | "catch" | "hud" | "permit" | "reply";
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
  | "type"
  | "discord"
  | "apps"
  | "video"
  | "activity"
  | "devices"
  | "system";
export const MODULES: ModuleId[] = ["home", "claude", "media", "ask", "focus", "inbox", "calendar", "shelf", "clips", "notes", "type", "discord", "apps", "video", "activity", "devices", "system"];

/** What Music shows: the song, what you saved, or one of the pages. */
export type MusicView = "now" | "saved" | "youtube" | "ytmusic" | "spotify";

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
  /** The card fills the screen (typewriter, chats). */
  full: boolean;
  /** The window is changing size: nothing may be laid over the card yet. */
  moving: boolean;
  /** Unseen for a moment, while the window underneath changes size. */
  dim: boolean;
  /** Part of the window that's on the screen. */
  win: { w: number; h: number };
  /** The open card stays when something else is clicked. */
  pinned: boolean;
  /** The chat shown in the Discord section (its app key). */
  chat: string;
  music: MusicView;
  /** The app inside Ash that the Apps section shows (null: choosing one). */
  hosted: number | null;
  /** The message being answered on the island. */
  reply: NotifItem | null;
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
  full: false,
  moving: false,
  dim: false,
  win: { w: WINDOW_W, h: WINDOW_H },
  pinned: false,
  chat: "discord",
  music: "now",
  hosted: null,
  reply: null,
  set: (patch) => set(patch),
}));
