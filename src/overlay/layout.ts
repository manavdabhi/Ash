// Geometry of the overlay. The native window is a fixed 960×560 (logical px)
// at the top centre of the primary monitor; the island lives at its top centre.
// Keep in sync with WIDTH/HEIGHT in src-tauri/src/overlay.rs.

import type { Banner } from "@/bindings/Banner";
import type { DockStyle } from "@/bindings/DockStyle";
import type { Mode, ModuleId } from "@/store/ui";

export const WINDOW_W = 960;
export const WINDOW_H = 560;

export interface Size {
  w: number;
  h: number;
  /** Corner radius. */
  r: number;
}

/** Height of the tab row at the top of an open card. */
export const TABS_H = 46;

/** Each card's own size; the island resizes to fit as you switch. */
export const CARD: Record<ModuleId, { w: number; h: number }> = {
  home: { w: 600, h: 226 },
  claude: { w: 680, h: 316 },
  media: { w: 610, h: 256 },
  ask: { w: 570, h: 218 },
  focus: { w: 570, h: 246 },
  inbox: { w: 600, h: 262 },
  calendar: { w: 620, h: 288 },
  shelf: { w: 610, h: 256 },
  clips: { w: 620, h: 226 },
  notes: { w: 600, h: 262 },
  activity: { w: 600, h: 240 },
  devices: { w: 620, h: 262 },
  system: { w: 600, h: 240 },
};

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
export function hitRect(size: Size, y: number, bubble: number, tucked = false) {
  const pad = 3;
  const top = tucked ? Math.min(y, 0) : y;
  return { x: (WINDOW_W - size.w) / 2 - pad, y: top - pad, w: size.w + bubble + pad * 2, h: y - top + size.h + pad * 2 };
}

/** Tucked away: only the very edge of the screen, at the island's place. */
export function edgeRect() {
  return { x: WINDOW_W / 2 - 105, y: -2, w: 210, h: 4.5 };
}

/** Wider zone that grabs the mouse while something is dragged near the island. */
export function catchRect(y: number) {
  return { x: WINDOW_W / 2 - 210, y: Math.max(0, y - 6), w: 420, h: 150 };
}

export function cardSize(module: ModuleId, heights?: Partial<Record<ModuleId, number>>) {
  const base = CARD[module];
  return { w: base.w, h: heights?.[module] ?? base.h };
}
