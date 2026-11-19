// Geometry of the overlay. The native window is a fixed 800×480 (logical px)
// at the top centre of the primary monitor; the pill lives at its top centre.
// Keep in sync with WIDTH/HEIGHT in src-tauri/src/overlay.rs.

import type { Banner } from "@/bindings/Banner";
import type { Mode, ModuleId } from "@/store/ui";

export const WINDOW_W = 800;
export const WINDOW_H = 480;

export interface Size {
  w: number;
  h: number;
  r: number;
}

const BASE: Record<Mode, Size> = {
  collapsed: { w: 120, h: 32, r: 16 },
  hover: { w: 296, h: 40, r: 20 },
  banner: { w: 372, h: 60, r: 30 },
  catch: { w: 360, h: 96, r: 34 },
  expanded: { w: 540, h: 276, r: 32 },
};

/** Collapsed pill grows a little to fit the equaliser while music plays. */
const COLLAPSED_PLAYING: Size = { w: 140, h: 32, r: 16 };

/**
 * Each card's own size: the island resizes to fit as you switch, instead of
 * one fixed box. The page area inside is (w - 40) × (h - 116).
 */
export const CARD: Record<ModuleId, { w: number; h: number }> = {
  today: { w: 540, h: 276 },
  inbox: { w: 540, h: 276 },
  activity: { w: 540, h: 276 },
  media: { w: 480, h: 252 },
  shelf: { w: 540, h: 262 },
  salah: { w: 540, h: 276 },
  system: { w: 520, h: 240 },
};

/** Card height for a page of `pageH` px of content. */
export const cardHeightFor = (pageH: number) => Math.round(pageH + 116);

export function cardSize(module: ModuleId, heights?: Partial<Record<ModuleId, number>>) {
  const base = CARD[module];
  return { w: base.w, h: heights?.[module] ?? base.h };
}

/** Taller banner for messages, codes and anything with buttons. */
const BANNER_RICH: Size = { w: 440, h: 84, r: 28 };

export function isRichBanner(b: Pick<Banner, "body" | "actions" | "kind"> | null | undefined): boolean {
  return !!b && (!!b.body || (b.actions?.length ?? 0) > 0 || b.kind === "ashleyConfirm");
}

export function sizeFor(
  mode: Mode,
  scale: number,
  playing: boolean,
  rich = false,
  card?: { w: number; h: number },
): Size {
  const s =
    mode === "collapsed" && playing
      ? COLLAPSED_PLAYING
      : mode === "banner" && rich
        ? BANNER_RICH
        : mode === "expanded" && card
          ? { ...card, r: BASE.expanded.r }
          : BASE[mode];
  return { w: Math.round(s.w * scale), h: Math.round(s.h * scale), r: Math.round(s.r * scale) };
}

/** The interactive rectangle (window-relative) for a given pill size. */
export function hitRect(size: Size, offsetY: number) {
  const pad = 3;
  return {
    x: (WINDOW_W - size.w) / 2 - pad,
    y: offsetY - pad,
    w: size.w + pad * 2,
    h: size.h + pad * 2,
  };
}

/** Wider zone that grabs the mouse while something is dragged near the pill. */
export function catchRect(offsetY: number) {
  return { x: WINDOW_W / 2 - 200, y: Math.max(0, offsetY - 6), w: 400, h: 140 };
}
