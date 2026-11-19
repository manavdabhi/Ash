// Personality presentation state: time-of-day phase, tiredness, the current
// whole-pill effect (squish, wobble…) and floating particles (Zz, notes…).

import { create } from "zustand";
import type { Phase } from "./ambient";

export type FxName =
  | "squish"
  | "bounce"
  | "wobble"
  | "jump"
  | "headshake"
  | "squeeze"
  | "unsqueeze"
  | "stretchY"
  | "stretchX"
  | "press"
  | "unpress";

export type ParticleKind = "z" | "note" | "spark" | "heart" | "zap";

export interface Particle {
  id: number;
  kind: ParticleKind;
  /** Start offset from the pill's right/centre (px). */
  x: number;
  y: number;
  /** Travel (px). */
  dx: number;
  dy: number;
  delay: number;
  rotate: number;
  size: number;
}

interface PersonalityState {
  phase: Phase;
  tired: number;
  fx: { name: FxName; id: number } | null;
  particles: Particle[];
}

export const usePersonality = create<PersonalityState>(() => ({
  phase: "day",
  tired: 0,
  fx: null,
  particles: [],
}));

let seq = 0;

export function playFx(name: FxName) {
  usePersonality.setState({ fx: { name, id: ++seq } });
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/** Spawn a few particles that float off the pill and fade. */
export function spawn(kind: ParticleKind, count: number) {
  const list: Particle[] = [];
  for (let i = 0; i < count; i++) {
    const side = kind === "z" || kind === "note" ? 1 : Math.random() < 0.5 ? -1 : 1;
    list.push({
      id: ++seq,
      kind,
      x: side * rand(4, 18),
      y: rand(-6, 6),
      dx: side * rand(26, 56),
      dy: kind === "z" ? rand(-14, -4) : rand(-12, 16),
      delay: i * (kind === "z" ? 0.45 : 0.12),
      rotate: rand(-25, 25),
      size: kind === "z" ? 9 + i * 2 : rand(9, 13),
    });
  }
  usePersonality.setState((s) => ({ particles: [...s.particles, ...list] }));
}

export function removeParticle(id: number) {
  usePersonality.setState((s) => ({ particles: s.particles.filter((p) => p.id !== id) }));
}
