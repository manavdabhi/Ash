// Geometry of the overlay. The native window is a fixed 1040×680 (logical px)
// at the top centre of the primary monitor, or as big as the screen while a
// card is full size; the island lives at its top centre.
// Keep in sync with WIDTH/HEIGHT in src-tauri/src/overlay.rs.

import type { Banner } from "@/bindings/Banner";
import type { DockStyle } from "@/bindings/DockStyle";
import type { Mode, ModuleId, MusicView } from "@/store/ui";

export const WINDOW_W = 1040;
export const WINDOW_H = 680;

export interface Size {
  w: number;
  h: number;
  /** Corner radius. */
  r: number;
}

/** Space above and below a card's content. */
export const PAD = 14;

/** The bar with the tabs, floating under an open card. */
export const DOCK = { w: 664, h: 42, gap: 9 };

/** Each card's own size; the island resizes to fit as you switch. */
export const CARD: Record<ModuleId, { w: number; h: number }> = {
  home: { w: 672, h: 196 },
  claude: { w: 690, h: 286 },
  media: { w: 672, h: 262 },
  ask: { w: 672, h: 188 },
  focus: { w: 672, h: 216 },
  inbox: { w: 672, h: 232 },
  calendar: { w: 672, h: 258 },
  shelf: { w: 672, h: 226 },
  clips: { w: 672, h: 196 },
  notes: { w: 672, h: 232 },
  type: { w: 720, h: 336 },
  discord: { w: 964, h: 572 },
  apps: { w: 964, h: 572 },
  video: { w: 964, h: 572 },
  activity: { w: 672, h: 210 },
  devices: { w: 672, h: 232 },
  system: { w: 672, h: 210 },
};

/** Cards that can fill the screen (Music only while it shows a page). */
export const CAN_FILL: ReadonlySet<ModuleId> = new Set<ModuleId>(["type", "discord", "apps", "video", "media"]);

/** Music's own views; a page needs the room of a chat. */
export const MUSIC_SIZE = { now: CARD.media, saved: { w: 672, h: 372 }, page: { w: 964, h: 572 } };

/** Compact widths by what is going on. */
export type LiveKind = "claude" | "timer" | "media" | null;
const LIVE_W: Record<Exclude<LiveKind, null>, number> = { claude: 268, timer: 196, media: 184 };

export function isRichBanner(b: Pick<Banner, "body" | "actions" | "kind"> | null | undefined): boolean {
  return !!b && (!!b.body || (b.actions?.length ?? 0) > 0 || b.kind === "ashleyConfirm" || b.kind === "bluetooth");
}

export interface SizeInput {
  mode: Mode;
  scale: number;
  dock: DockStyle;
  live: LiveKind;
  rich: boolean;
  card: { w: number; h: number };
  /** A question that takes a few lines. */
  tall?: boolean;
}

export function sizeFor({ mode, scale, dock, live, rich, card, tall = false }: SizeInput): Size {
  const notch = dock === "notch";
  const s: Size = (() => {
    switch (mode) {
      case "collapsed":
        return { w: live ? LIVE_W[live] : notch ? 132 : 120, h: notch ? 34 : 32, r: notch ? 15 : 16 };
      case "hover":
        return { w: 348, h: notch ? 46 : 44, r: notch ? 20 : 22 };
      case "hud":
        return { w: 290, h: notch ? 40 : 38, r: 19 };
      case "banner":
        return rich ? { w: 448, h: 86, r: 30 } : { w: 372, h: 60, r: notch ? 24 : 30 };
      case "permit":
        return { w: 468, h: tall ? 190 : 156, r: 30 };
      case "reply":
        return { w: 480, h: tall ? 158 : 132, r: 30 };
      case "catch":
        return { w: 380, h: 132, r: 34 };
      case "expanded":
        return { ...card, r: 30 };
    }
  })();
  return { w: Math.round(s.w * scale), h: Math.round(s.h * scale), r: Math.round(s.r * scale) };
}

/** Diameter of the bubble beside the island, and the gap between them. */
export const BUBBLE = 32;
export const BUBBLE_GAP = 8;

/**
 * The interactive rectangle (window-relative) for a given island size. A
 * tucked island that came out keeps the strip above it too: the cursor that
 * called it is still resting at the edge.
 */
export function hitRect(size: Size, y: number, bubble: number, tucked = false, winW = WINDOW_W) {
  const pad = 3;
  const top = tucked ? Math.min(y, 0) : y;
  return { x: (winW - size.w) / 2 - pad, y: top - pad, w: size.w + bubble + pad * 2, h: y - top + size.h + pad * 2 };
}

/** An open card and the bar under it. */
export function withDock(size: Size, scale: number): Size {
  return { ...size, w: Math.max(size.w, Math.round(DOCK.w * scale)), h: size.h + Math.round((DOCK.gap + DOCK.h) * scale) };
}

/** Tucked away: only the very edge of the screen, at the island's place. */
export function edgeRect(winW = WINDOW_W) {
  return { x: winW / 2 - 105, y: -2, w: 210, h: 4.5 };
}

/** Wider zone that grabs the mouse while something is dragged near the island. */
export function catchRect(y: number, winW = WINDOW_W) {
  return { x: winW / 2 - 210, y: Math.max(0, y - 6), w: 420, h: 150 };
}

/** Room for a card (at size 1) in a window this big: margins, bar and glow stay free. */
export function roomFor(win: { w: number; h: number }, scale: number) {
  return { w: win.w / scale - 32, h: win.h / scale - 8 - DOCK.gap - DOCK.h - 18 };
}

export interface CardOpts {
  heights?: Partial<Record<ModuleId, number>>;
  /** Music's view. */
  music?: MusicView;
  win?: { w: number; h: number };
  scale?: number;
  full?: boolean;
}

export function cardSize(module: ModuleId, { heights, music = "now", win = { w: WINDOW_W, h: WINDOW_H }, scale = 1, full = false }: CardOpts = {}) {
  const base = module === "media" ? MUSIC_SIZE[music === "now" || music === "saved" ? music : "page"] : CARD[module];
  const room = roomFor(win, scale);
  if (full && CAN_FILL.has(module)) return { w: Math.floor(room.w), h: Math.floor(room.h) };
  return { w: Math.floor(Math.min(base.w, room.w)), h: Math.floor(Math.min(heights?.[module] ?? base.h, room.h)) };
}
