// Spring presets and content entrances. Everything in Ash moves on springs or
// short eased fades; no linear tweens.
//
// The island's width and height each run on their own spring and keep their
// momentum when interrupted, so it can change its mind mid-move without a
// jump. Content fades in from a soft blur *during* the morph.

import type { Transition } from "motion/react";

/** The island growing. Width leads, height follows a touch later, so it unfolds. */
export const growW: Transition = { type: "spring", stiffness: 760, damping: 43, mass: 1 };
export const growH: Transition = { type: "spring", stiffness: 560, damping: 37, mass: 1 };

/** Going back: height first, firm, no bounce. */
export const shrinkW: Transition = { type: "spring", stiffness: 820, damping: 56, mass: 1 };
export const shrinkH: Transition = { type: "spring", stiffness: 1050, damping: 62, mass: 1 };

/** Following the hand while it's being slid. */
export const follow: Transition = { type: "spring", stiffness: 2600, damping: 90, mass: 1 };

/** The eyes flying from place to place. */
export const fly: Transition = { type: "spring", stiffness: 420, damping: 30, mass: 1 };

/** The typewriter's carriage: there before the next letter. */
export const typing: Transition = { type: "spring", stiffness: 1500, damping: 62, mass: 0.7 };

/** Buttons and tiles answering the cursor. */
export const touch: Transition = { type: "spring", stiffness: 900, damping: 30, mass: 0.6 };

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
  /** Starting blur in px. 0 for big things: blurring a whole card costs frames. */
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
  const soft = (px: number) => (blur ? { filter: `blur(${px}px)` } : {});
  return {
    initial: { opacity: 0, x: o.x ?? 0, y: o.y ?? 0, scale: o.scale ?? 0.97, ...soft(blur) },
    animate: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      ...soft(0),
      transition: {
        default: { ...fadeIn, delay },
        x: { ...content, delay },
        y: { ...content, delay },
        scale: { ...content, delay },
      },
      ...(blur ? { transitionEnd: { filter: "none" } } : {}),
    },
    exit: { opacity: 0, scale: 0.985, ...soft(Math.round(blur * 0.6)), transition: fadeOut },
  };
}
