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
  | "inbox"
  | "calendar"
  | "shelf"
  | "clips"
  | "type"
  | "board"
  | "apps"
  | "files"
  | "video"
  | "activity"
  | "devices"
  | "system";
export const MODULES: ModuleId[] = ["home", "claude", "media", "ask", "inbox", "calendar", "shelf", "clips", "type", "board", "apps", "files", "video", "activity", "devices", "system"];

/** What Music shows: the song, or what you saved. */
export type MusicView = "now" | "saved";

/** A tab in Apps: an app of this PC, or a page. */
export type AppTab = { app: number } | { page: string };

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
  gaze: { x: number; y: number } | null;
  cursor: { x: number; y: number } | null;
  banner: ShownBanner | null;
  /** Something is being dragged over the pill. */
  drag: { kinds: string[]; caught: number } | null;
  /** Cards that size themselves to their content (e.g. the inbox). */
  cardHeights: Partial<Record<ModuleId, number>>;
  /** The card fills the screen (typewriter, apps, videos). */
  full: boolean;
  /** Files are held over the Viewer. */
  over: boolean;
  /** The window is changing size: nothing may be laid over the card yet. */
  moving: boolean;
  /** Unseen for a moment, while the window underneath changes size. */
  dim: boolean;
  /** Part of the window that's on the screen. */
  win: { w: number; h: number };
  /** The open card stays when something else is clicked. */
  pinned: boolean;
  music: MusicView;
  /** Saved music on its way: shown until it plays. */
  starting: { what: string; title: string; by: string; cover: string | null; url: string } | null;
  /** The app or website the Apps section shows (null: choosing one). */
  tab: AppTab | null;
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
  gaze: null,
  banner: null,
  drag: null,
  cardHeights: {},
  full: false,
  over: false,
  moving: false,
  dim: false,
  win: { w: WINDOW_W, h: WINDOW_H },
  pinned: false,
  music: "now",
  starting: null,
  tab: null,
  reply: null,
  set: (patch) => set(patch),
}));
