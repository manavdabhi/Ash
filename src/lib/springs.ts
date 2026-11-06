// Spring presets. Everything in Ash moves on springs; no linear tweens.

import type { Transition } from "motion/react";

/** The pill's size/shape morph between states: snappy with a hint of overshoot. */
export const morph: Transition = { type: "spring", stiffness: 430, damping: 34, mass: 0.9 };

/** Hover pop: quick and lively. */
export const hover: Transition = { type: "spring", stiffness: 560, damping: 30, mass: 0.7 };

/** Collapsing back: a touch gentler. */
export const settle: Transition = { type: "spring", stiffness: 340, damping: 34, mass: 0.9 };

/** Content fading/sliding inside the pill. */
export const content: Transition = { type: "spring", stiffness: 520, damping: 40, mass: 0.6 };

/** Module pager slide. */
export const pager: Transition = { type: "spring", stiffness: 380, damping: 38, mass: 0.8 };

/** Bars and meters growing. */
export const meter: Transition = { type: "spring", stiffness: 180, damping: 26, mass: 1 };

/** Reduced-motion: short, critically damped. */
export const reduced: Transition = { type: "spring", stiffness: 600, damping: 60, mass: 0.6 };
