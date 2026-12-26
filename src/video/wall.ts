// Where each video goes on the wall. Nothing here touches the page.

import type { WallLayout } from "@/bindings/WallLayout";

export interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const GAP = 6;
/** The strip with a video's title above it. */
export const BAR = 24;
const RATIO = 16 / 9;

/** Same-sized places in a box, as large as they get. */
export function grid(n: number, box: Place): Place[] {
  if (n <= 0) return [];
  let best = { area: -1, cols: 1, w: 0, h: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = (box.w - GAP * (cols - 1)) / cols;
    const h = (box.h - GAP * (rows - 1)) / rows;
    // What the picture itself gets.
    const seen = Math.min(w, Math.max(0, h - BAR) * RATIO);
    const area = seen * (seen / RATIO);
    if (area > best.area + 0.5) best = { area, cols, w, h };
  }
  const { cols, w, h } = best;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    // The last row, if not full, is centred.
    const inRow = Math.min(cols, n - row * cols);
    const shift = ((cols - inRow) * (w + GAP)) / 2;
    return { x: box.x + shift + (i % cols) * (w + GAP), y: box.y + row * (h + GAP), w, h };
  });
}

/** A place for each of `ids`, in their order. */
export function arrange(ids: string[], main: string, layout: WallLayout, w: number, h: number): Place[] {
  const all = { x: 0, y: 0, w, h };
  if (layout === "grid" || ids.length < 2) return grid(ids.length, all);
  const at = Math.max(0, ids.indexOf(main));
  const others = ids.length - 1;
  // More beside it: a wider side.
  const side = Math.min(w * 0.42, Math.max(150, w * (others > 4 ? 0.36 : 0.24)));
  const rest = grid(others, { x: w - side, y: 0, w: side, h });
  rest.splice(at, 0, { x: 0, y: 0, w: w - side - GAP, h });
  return rest;
}
