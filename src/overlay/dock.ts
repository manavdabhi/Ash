// Where the island lives: floating, stuck to the edge as a notch, or tucked
// away. You choose by holding the pill and sliding it: up a little sticks it
// to the top, all the way up tucks it away, and pulling down brings it back.
// Pure maths; the island follows it and the controller applies the result.

import type { DockStyle } from "@/bindings/DockStyle";

export type Zone = "floating" | "notch" | "tucked";

export interface DockState {
  dock: DockStyle;
  tucked: boolean;
}

/** Movement (px) before a press counts as a slide rather than a click. */
export const DRAG_START = 5;

export function zoneOf(s: DockState): Zone {
  return s.tucked ? "tucked" : s.dock;
}

/** Where letting go would leave it. `dy` is the slide, `y` the cursor's height. */
export function zoneFor(from: DockState, dy: number, y: number): Zone {
  if (from.tucked) return dy >= 16 ? from.dock : "tucked";
  // The cursor can't go above the screen, so reaching the edge counts as "all the way".
  const atEdge = y <= 3 && dy <= -DRAG_START;
  if (from.dock === "notch") {
    if (atEdge || dy <= -9) return "tucked";
    return dy >= 26 ? "floating" : "notch";
  }
  if (atEdge || dy <= -24) return "tucked";
  return dy <= -8 ? "notch" : "floating";
}

export function applyZone(from: DockState, z: Zone): DockState {
  return z === "tucked" ? { dock: from.dock, tucked: true } : { dock: z, tucked: false };
}

/** How far the island follows the hand: freely up, like elastic down. */
export function followY(dy: number): number {
  return dy <= 0 ? dy : 54 * (1 - Math.exp(-dy / 70));
}

export const ZONE_HINT: Record<Zone, string> = {
  floating: "Let go to float",
  notch: "Let go to stick to the top",
  tucked: "Let go to tuck away",
};
