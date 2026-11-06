// Each mood is just a set of eye parameters. Adding a mood = adding a row.
//
// open    vertical openness (1 = normal)
// top     top-lid roundness (1 = round, 0 = flat lid)
// bottom  bottom roundness (1 = round, negative = curves up → happy ^ ^)
// width   eye width multiplier
// tilt    radians; positive slants the inner corners down (focused)
// lookX/Y resting gaze bias (-1 … 1)
// glow    glow strength
// color   eye colour (RGB)

import type { Mood } from "@/bindings/Mood";

export interface EyeShape {
  open: number;
  top: number;
  bottom: number;
  width: number;
  tilt: number;
  lookX: number;
  lookY: number;
  glow: number;
  color: [number, number, number];
}

const WHITE_VIOLET: [number, number, number] = [237, 233, 254];

export const MOODS: Record<Mood, EyeShape> = {
  calm: { open: 1, top: 1, bottom: 1, width: 1, tilt: 0, lookX: 0, lookY: 0, glow: 0.8, color: WHITE_VIOLET },
  happy: { open: 0.95, top: 1.05, bottom: -0.5, width: 1.3, tilt: 0, lookX: 0, lookY: -0.12, glow: 1.05, color: [245, 243, 255] },
  focused: { open: 0.6, top: 0.36, bottom: 0.95, width: 1.2, tilt: 0.11, lookX: 0, lookY: 0.05, glow: 0.62, color: WHITE_VIOLET },
  sleepy: { open: 0.44, top: 0.2, bottom: 0.9, width: 1.25, tilt: -0.07, lookX: 0, lookY: 0.4, glow: 0.38, color: [221, 214, 254] },
  alert: { open: 1.24, top: 1.12, bottom: 1.12, width: 1.08, tilt: 0, lookX: 0, lookY: -0.05, glow: 1.5, color: [248, 246, 255] },
  listening: { open: 1.1, top: 1.06, bottom: 1, width: 1.06, tilt: 0, lookX: 0, lookY: -0.12, glow: 1.25, color: [221, 214, 254] },
  thinking: { open: 0.82, top: 0.72, bottom: 0.95, width: 1.12, tilt: 0.05, lookX: 0.55, lookY: -0.55, glow: 0.95, color: WHITE_VIOLET },
  working: { open: 0.7, top: 0.5, bottom: 0.95, width: 1.16, tilt: 0.1, lookX: 0, lookY: 0.1, glow: 1.05, color: WHITE_VIOLET },
};

/** Moods that want continuous gentle motion (glow breathing / glancing). */
export const ANIMATED_MOODS: Mood[] = ["listening", "thinking", "working"];
