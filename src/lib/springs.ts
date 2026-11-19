// Spring presets and content entrances. Everything in Ash moves on springs or
// short eased fades; no linear tweens.
//
// Tuned against a frame-by-frame reading of a reference "island" UI: the shape
// reaches ~90 % of its new size in ~70 ms and settles by ~170 ms with only a
// hint of overshoot, while its content fades in from a soft blur *during* the
// morph instead of waiting for it.

import type { Transition } from "motion/react";

/** The pill's size/shape morph (open, banners, switching cards): fast, ~1 % overshoot. */
export const morph: Transition = { type: "spring", stiffness: 1800, damping: 70, mass: 1 };

/** Hover pop: quick with a little life. */
export const hover: Transition = { type: "spring", stiffness: 1500, damping: 58, mass: 1 };

/** Collapsing back: firm, no bounce. */
export const settle: Transition = { type: "spring", stiffness: 2400, damping: 90, mass: 1 };

/** Positional content movement inside the pill. */
export const content: Transition = { type: "spring", stiffness: 1600, damping: 72, mass: 1 };

/** Bars and meters growing. */
export const meter: Transition = { type: "spring", stiffness: 180, damping: 26, mass: 1 };

/** Reduced-motion: short, critically damped. */
export const reduced: Transition = { type: "spring", stiffness: 600, damping: 60, mass: 0.6 };

/** Opacity/blur in: quick out of the gate, soft landing. */
export const fadeIn: Transition = { duration: 0.14, ease: [0.22, 1, 0.36, 1] };

/** Opacity/blur out: gone in a couple of frames. */
export const fadeOut: Transition = { duration: 0.07, ease: [0.4, 0, 1, 1] };

interface EnterOpts {
  delay?: number;
  x?: number;
  y?: number;
  /** Starting scale (1 = none). */
  scale?: number;
  /** Starting blur in px. */
  blur?: number;
}

/**
 * Motion props for content that appears inside the pill: it fades in from a
 * soft blur and a touch smaller, then the filter is removed entirely so text
 * stays crisp at rest. With reduced motion it's a plain quick fade.
 */
export function blurIn(reduce: boolean, o: EnterOpts = {}) {
  const delay = o.delay ?? 0;
  if (reduce) {
    return {
      initial: { opacity: 0 },
      animate: { opacity: 1, transition: { duration: 0.12, delay } },
      exit: { opacity: 0, transition: { duration: 0.06 } },
    };
  }
  const blur = o.blur ?? 6;
  return {
    initial: { opacity: 0, x: o.x ?? 0, y: o.y ?? 0, scale: o.scale ?? 0.97, filter: `blur(${blur}px)` },
    animate: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      filter: "blur(0px)",
      transition: {
        default: { ...fadeIn, delay },
        x: { ...content, delay },
        y: { ...content, delay },
        scale: { ...content, delay },
      },
      transitionEnd: { filter: "none" },
    },
    exit: { opacity: 0, scale: 0.985, filter: `blur(${Math.round(blur * 0.6)}px)`, transition: fadeOut },
  };
}
