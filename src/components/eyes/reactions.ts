// Ash's little reactions. Each is a short timeline of eye poses played on top
// of the current mood; when it ends (or is interrupted) the eyes spring back
// to the mood's resting face. Adding a reaction = adding a function here.

import type { ReactionFn } from "./engine";

const POP = { stiffness: 420, damping: 18 };
const SLOW = { stiffness: 50, damping: 14 };
const HAPPY = { open: 0.92, top: 1.05, bottom: -0.48, width: 1.28, tilt: 0 };

export const reactions = {
  /** Stroked back and forth: happy eyes and a blush. */
  pet: (): ReactionFn => async (e, t) => {
    e.pose({ ...HAPPY, blush: 0.75, lookY: -0.1 }, POP);
    e.kick("scale", 1.4);
    await t.sleep(1300);
  },

  /** Petted a lot: heart eyes and sparkles. */
  love: (): ReactionFn => async (e, t) => {
    e.pose({ heart: 1, blush: 0.9, sparkle: 1, lookX: 0, lookY: -0.1 }, POP);
    e.kick("scale", 2.6);
    if (!(await t.sleep(700))) return;
    e.kick("scale", 1.8);
    if (!(await t.sleep(900))) return;
    e.pose({ heart: 0, sparkle: 0, ...HAPPY }, POP);
    await t.sleep(600);
  },

  /** Cursor circled the eyes: spirals, a wobble, then shake it off. */
  dizzy: (): ReactionFn => async (e, t) => {
    e.pose({ spiral: 1, open: 1, top: 1, bottom: 1 }, POP);
    for (let i = 0; i < 6; i++) {
      e.pose({ lookX: i % 2 ? 0.45 : -0.45, lookY: i % 2 ? -0.2 : 0.25 }, { stiffness: 120, damping: 10 });
      if (!(await t.sleep(260))) return;
    }
    e.pose({ spiral: 0, lookX: 0, lookY: 0 }, POP);
    if (!(await t.sleep(250))) return;
    e.doubleBlink();
    e.kick("scale", 1.2);
    await t.sleep(500);
  },

  /** Cursor rushed at the pill: wide eyes and a jump. */
  startled: (): ReactionFn => async (e, t) => {
    e.pose({ open: 1.36, top: 1.2, bottom: 1.2, width: 1.05, glow: 1.6 }, { stiffness: 700, damping: 22 });
    e.kick("scale", 3.2);
    if (!(await t.sleep(520))) return;
    e.blink();
    await t.sleep(380);
  },

  /** Shaken at: >_< for a moment. */
  annoyed: (): ReactionFn => async (e, t) => {
    e.pose({ chevron: 1, blush: 0.2 }, POP);
    e.kick("scale", -1.2);
    if (!(await t.sleep(950))) return;
    e.pose({ chevron: 0 }, POP);
    e.blink();
    await t.sleep(300);
  },

  /** Stared at: looks away, blushing, then peeks back. */
  shy: (towardsX: number): ReactionFn => async (e, t) => {
    const away = towardsX >= 0 ? -1 : 1;
    e.pose({ lookX: 0.9 * away, lookY: 0.4, blush: 0.85, open: 0.86, top: 0.92 }, { stiffness: 160, damping: 18 });
    if (!(await t.sleep(1500))) return;
    e.pose({ lookX: -0.45 * away, lookY: 0.15 }, { stiffness: 220, damping: 20 });
    if (!(await t.sleep(650))) return;
    e.blink();
    e.pose({ lookX: 0.6 * away, lookY: 0.35 }, { stiffness: 160, damping: 18 });
    await t.sleep(700);
  },

  /** Pressed and held: squeezed >_< until released. */
  squeeze: (): ReactionFn => async (e, t) => {
    e.pose({ chevron: 1, blush: 0.45, lookX: 0, lookY: 0 }, POP);
    await t.sleep(8000);
  },

  /** Let go after a squeeze: a happy bounce with sparkles. */
  release: (): ReactionFn => async (e, t) => {
    e.pose({ chevron: 0, ...HAPPY, sparkle: 0.85, blush: 0.4 }, POP);
    e.kick("scale", 3);
    if (!(await t.sleep(550))) return;
    e.set("sparkle", 0);
    await t.sleep(500);
  },

  /** Sleepy: a slow yawn. */
  yawn: (): ReactionFn => async (e, t) => {
    e.pose({ open: 0.08, top: 0.15, bottom: 1.1, lookY: -0.2 }, SLOW);
    if (!(await t.sleep(1300))) return;
    e.pose({ open: 0.5, top: 0.3 }, SLOW);
    if (!(await t.sleep(500))) return;
    e.blink(true);
    await t.sleep(500);
  },

  /** Back from a break or the lock screen: blink awake, look around. */
  wakeUp: (): ReactionFn => async (e, t) => {
    e.doubleBlink();
    if (!(await t.sleep(450))) return;
    e.pose({ open: 1.18, top: 1.1, bottom: 1.05 }, POP);
    e.kick("scale", 1.8);
    e.set("lookX", -0.6, { stiffness: 200, damping: 20 });
    if (!(await t.sleep(380))) return;
    e.set("lookX", 0.6, { stiffness: 200, damping: 20 });
    if (!(await t.sleep(380))) return;
    e.set("lookX", 0);
    await t.sleep(300);
  },

  /** Ash just started (sign-in): eyes open slowly and look around. */
  boot: (): ReactionFn => async (e, t) => {
    e.s.open.value = 0.04;
    e.s.open.velocity = 0;
    e.s.glow.value = 0;
    e.pose({ open: 0.04, glow: 0.2 });
    if (!(await t.sleep(450))) return;
    e.pose({ open: 0.55, glow: 0.6 }, SLOW);
    if (!(await t.sleep(600))) return;
    e.blink(true);
    if (!(await t.sleep(400))) return;
    e.pose({ open: 1.05, glow: 0.9 }, { stiffness: 160, damping: 16 });
    e.set("lookX", -0.55, { stiffness: 160, damping: 18 });
    if (!(await t.sleep(420))) return;
    e.set("lookX", 0.55, { stiffness: 160, damping: 18 });
    if (!(await t.sleep(420))) return;
    e.set("lookX", 0);
    e.kick("scale", 1.5);
    await t.sleep(400);
  },

  /** Caught something dropped on the shelf: gulp! */
  gulp: (): ReactionFn => async (e, t) => {
    e.pose({ ...HAPPY, sparkle: 0.8 }, POP);
    e.kick("scale", 2.4);
    if (!(await t.sleep(700))) return;
    e.set("sparkle", 0);
    await t.sleep(400);
  },

  /** Something done: a soft bloom of light. */
  bloom: (): ReactionFn => async (e, t) => {
    e.pose({ ...HAPPY, glow: 2.2, sparkle: 1, blush: 0.25 }, SLOW);
    if (!(await t.sleep(1500))) return;
    e.pose({ sparkle: 0, glow: 1 }, SLOW);
    await t.sleep(500);
  },

  /** Charger plugged in: a glance down, then a happy zap. */
  charge: (): ReactionFn => async (e, t) => {
    e.pose({ lookX: 0.5, lookY: 0.6 }, { stiffness: 260, damping: 22 });
    if (!(await t.sleep(320))) return;
    e.pose({ ...HAPPY, lookX: 0, lookY: -0.1, glow: 1.5, sparkle: 0.5 }, POP);
    e.kick("scale", 2);
    if (!(await t.sleep(800))) return;
    e.set("sparkle", 0);
    await t.sleep(300);
  },

  /** Music started: a look towards the equaliser, then a happy face. */
  musicStart: (): ReactionFn => async (e, t) => {
    e.pose({ lookX: 0.75, lookY: 0.1 }, { stiffness: 220, damping: 20 });
    if (!(await t.sleep(500))) return;
    e.pose({ ...HAPPY, lookX: 0.3 }, POP);
    e.kick("scale", 1.3);
    await t.sleep(700);
  },

  /** A message arrived: perk up and glance at it, then a blink. */
  notice: (): ReactionFn => async (e, t) => {
    e.pose({ open: 1.16, top: 1.08, bottom: 1.04, lookX: 0.75, lookY: 0.2, glow: 1.45 }, { stiffness: 520, damping: 20 });
    e.kick("scale", 1.6);
    if (!(await t.sleep(700))) return;
    e.blink();
    if (!(await t.sleep(260))) return;
    e.pose({ lookX: 0.35, lookY: 0.1, glow: 1 }, { stiffness: 220, damping: 22 });
    await t.sleep(300);
  },

  /** Claude finished: arms-up happy eyes, a hop, then hearts. */
  cheer: (): ReactionFn => async (e, t) => {
    e.pose({ ...HAPPY, sparkle: 1, blush: 0.5, lookX: 0, lookY: -0.2, glow: 2 }, POP);
    e.kick("scale", 3);
    if (!(await t.sleep(420))) return;
    e.kick("scale", 2.4);
    if (!(await t.sleep(420))) return;
    e.pose({ heart: 1, sparkle: 0.4 }, POP);
    e.kick("scale", 2);
    if (!(await t.sleep(1100))) return;
    e.pose({ heart: 0, sparkle: 0, glow: 1 }, POP);
    await t.sleep(300);
  },

  /** The daily greeting. */
  greet: (): ReactionFn => async (e, t) => {
    e.pose({ ...HAPPY, blush: 0.35, sparkle: 0.6 }, POP);
    e.kick("scale", 2);
    if (!(await t.sleep(900))) return;
    e.set("sparkle", 0);
    await t.sleep(600);
  },
};

export type ReactionName = keyof typeof reactions;
