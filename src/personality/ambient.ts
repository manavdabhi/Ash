// Ambient personality: the time of day tints the glow and sets how lively the
// eyes are; long unbroken screen time makes them a little tired.

export type Phase = "dawn" | "day" | "golden" | "dusk" | "night" | "late";

export interface PhaseLook {
  /** Glow tint (mixed into the purple). */
  tint: string;
  /** Glow strength multiplier. */
  glow: number;
  /** Blink interval multiplier (>1 = slower, drowsier blinks). */
  blink: number;
  /** Idle-glance interval multiplier (>1 = calmer). */
  drift: number;
  label: string;
}

export const PHASES: Record<Phase, PhaseLook> = {
  dawn: { tint: "#c4b5fd", glow: 0.9, blink: 1.15, drift: 1.2, label: "Dawn" },
  day: { tint: "#8b5cf6", glow: 1, blink: 1, drift: 1, label: "Day" },
  golden: { tint: "#c084fc", glow: 1.08, blink: 1, drift: 1, label: "Golden hour" },
  dusk: { tint: "#7c3aed", glow: 0.95, blink: 1.05, drift: 1.1, label: "Dusk" },
  night: { tint: "#6d28d9", glow: 0.8, blink: 1.25, drift: 1.4, label: "Night" },
  late: { tint: "#5b21b6", glow: 0.7, blink: 1.4, drift: 1.6, label: "Late night" },
};

/** The phase of the day at `now` (Unix ms, local clock). */
export function phaseAt(now: number): Phase {
  const hour = new Date(now).getHours();
  if (hour < 5) return "late";
  if (hour < 7) return "dawn";
  if (hour < 16) return "day";
  if (hour < 18) return "golden";
  if (hour < 20) return "dusk";
  return "night";
}

/** 0 = fresh … 1 = tired: rises from 2 h to 4 h of unbroken screen time. */
export function tiredness(continuousSecs: number): number {
  return Math.min(1, Math.max(0, (continuousSecs - 2 * 3600) / (2 * 3600)));
}

/** Greeting for the local hour. */
export function greeting(now: number, name: string): string {
  const h = new Date(now).getHours();
  const who = name.trim() ? `, ${name.trim()}` : "";
  if (h < 5) return `Still up${who}?`;
  if (h < 12) return `Good morning${who}`;
  if (h < 17) return `Good afternoon${who}`;
  if (h < 22) return `Good evening${who}`;
  return `Hey${who}, it's getting late`;
}
