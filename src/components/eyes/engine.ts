// The eyes engine: every visual parameter is a spring; the canvas redraws only
// while something moves. On top of the mood (decided by Rust) it plays short
// "reactions" (petted, dizzy, startled…) and then settles back into the mood.

import type { Mood } from "@/bindings/Mood";
import { drawEyes, CANVAS_H, CANVAS_W, type EyeFrame } from "./renderer";
import { ANIMATED_MOODS, MOODS } from "./moods";
import { BLINK, BOUNCE, GAZE, SOFT, Spring, type SpringConfig } from "./spring";

export type Param =
  | "open"
  | "top"
  | "bottom"
  | "width"
  | "tilt"
  | "lookX"
  | "lookY"
  | "glow"
  | "scale"
  | "blink"
  | "r"
  | "g"
  | "b"
  | "spiral"
  | "chevron"
  | "heart"
  | "blush"
  | "sparkle";

export type Pose = Partial<Record<Param, number>>;

/** Extra resolution so the eyes stay crisp when scaled up in the card. */
const HEADROOM = 2.4;
const FX: SpringConfig = { stiffness: 260, damping: 22 };

/** Lets a reaction wait, and tells it when it has been cancelled. */
export interface Timeline {
  sleep(ms: number): Promise<boolean>;
  readonly cancelled: boolean;
}

export type ReactionFn = (e: EyesEngine, t: Timeline) => Promise<void>;

export class EyesEngine {
  readonly s: Record<Param, Spring>;
  mood: Mood;
  /** Cursor / idle-glance offset added to the mood's resting gaze. */
  gaze = { x: 0, y: 0 };
  glowBoost = 0;
  /** Appearance setting × time of day. */
  glowIntensity = 1;
  glowColor: [number, number, number] = [167, 139, 250];
  /** 0 = fresh … 1 = tired (long session without a break). */
  tired = 0;
  reduceMotion = false;
  /** Nobody near: 60 frames a second are plenty, whatever the display can do. */
  resting = true;
  private spiralAngle = 0;
  private ratio = 1;
  private raf = 0;
  private last = 0;
  private ctx: CanvasRenderingContext2D;
  private reactionToken: { cancelled: boolean } | null = null;
  private timers = new Set<number>();

  constructor(
    private canvas: HTMLCanvasElement,
    mood: Mood,
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.mood = mood;
    const m = MOODS[mood];
    this.s = {
      open: new Spring(m.open, SOFT),
      top: new Spring(m.top, SOFT),
      bottom: new Spring(m.bottom, SOFT),
      width: new Spring(m.width, SOFT),
      tilt: new Spring(m.tilt, SOFT),
      lookX: new Spring(m.lookX, GAZE),
      lookY: new Spring(m.lookY, GAZE),
      glow: new Spring(m.glow, SOFT),
      scale: new Spring(1, BOUNCE),
      blink: new Spring(1, BLINK),
      r: new Spring(m.color[0], SOFT),
      g: new Spring(m.color[1], SOFT),
      b: new Spring(m.color[2], SOFT),
      spiral: new Spring(0, FX),
      chevron: new Spring(0, FX),
      heart: new Spring(0, FX),
      blush: new Spring(0, SOFT),
      sparkle: new Spring(0, FX),
    };
    this.resize();
  }

  /** Centre of the eyes in window (CSS) coordinates. */
  center(): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  get reacting(): boolean {
    return this.reactionToken !== null;
  }

  resize() {
    this.ratio = Math.max(1, window.devicePixelRatio || 1) * HEADROOM;
    this.canvas.width = Math.round(CANVAS_W * this.ratio);
    this.canvas.height = Math.round(CANVAS_H * this.ratio);
    this.wake();
  }

  /** Start the draw loop if it isn't running. */
  wake() {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (t: number) => {
    if (this.resting && this.last && t - this.last < 14) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 1 / 60;
    this.last = t;
    let moving = false;
    for (const k in this.s) moving = this.s[k as Param].step(dt) || moving;
    const s = this.s;
    if (s.spiral.value > 0.01) {
      this.spiralAngle += dt * 7;
      moving = true;
    }
    const f: EyeFrame = {
      open: s.open.value,
      top: s.top.value,
      bottom: s.bottom.value,
      width: s.width.value,
      tilt: s.tilt.value,
      lookX: s.lookX.value,
      lookY: s.lookY.value,
      glow: s.glow.value,
      scale: s.scale.value,
      blink: s.blink.value,
      r: s.r.value,
      g: s.g.value,
      b: s.b.value,
      spiral: Math.max(0, s.spiral.value),
      spiralAngle: this.spiralAngle,
      chevron: Math.max(0, s.chevron.value),
      heart: Math.max(0, s.heart.value),
      blush: Math.max(0, s.blush.value),
      sparkle: Math.max(0, s.sparkle.value),
      glowIntensity: this.glowIntensity,
      glowColor: this.glowColor,
    };
    drawEyes(this.ctx, this.ratio, f);
    if (moving) this.raf = requestAnimationFrame(this.frame);
    else {
      this.raf = 0;
      this.last = 0;
    }
  };

  set(p: Param, value: number, config?: SpringConfig) {
    this.s[p].to(value, config);
    this.wake();
  }

  pose(p: Pose, config?: SpringConfig) {
    for (const k in p) this.s[k as Param].to(p[k as Param]!, config);
    this.wake();
  }

  kick(p: Param, velocity: number) {
    if (this.reduceMotion) return;
    this.s[p].kick(velocity);
    this.wake();
  }

  /** The mood's resting face, adjusted for tiredness and gaze. */
  restingPose(): Pose {
    const m = MOODS[this.mood];
    // Tired eyes droop a little in the ordinary moods.
    const t = this.mood === "calm" || this.mood === "focused" ? this.tired : 0;
    return {
      open: m.open * (1 - 0.18 * t),
      top: Math.max(0.1, m.top - 0.45 * t),
      bottom: m.bottom,
      width: m.width + 0.08 * t,
      tilt: m.tilt - 0.04 * t,
      glow: m.glow * (1 - 0.2 * t) + this.glowBoost,
      r: m.color[0],
      g: m.color[1],
      b: m.color[2],
      lookX: clamp(m.lookX + this.gaze.x),
      lookY: clamp(m.lookY + this.gaze.y + 0.15 * t),
      spiral: 0,
      chevron: 0,
      heart: 0,
      blush: 0,
      sparkle: 0,
    };
  }

  applyMood() {
    if (this.reacting) return;
    this.pose(this.restingPose());
  }

  setMood(m: Mood) {
    const prev = this.mood;
    this.mood = m;
    // An alert interrupts any playful reaction.
    if (m === "alert") this.cancelReaction();
    if (this.reacting) return;
    this.applyMood();
    if (this.reduceMotion) return;
    if (m === "happy" && prev !== "happy") this.kick("scale", 2.4);
    if (m === "alert") {
      this.kick("scale", 1.6);
      this.glowBoost = 0.6;
      this.set("glow", MOODS.alert.glow + 0.6, { stiffness: 400, damping: 14 });
      this.after(420, () => {
        this.glowBoost = 0;
        this.set("glow", MOODS[this.mood].glow, SOFT);
        this.kick("scale", 1.2);
      });
    }
  }

  setGaze(x: number, y: number) {
    this.gaze = { x, y };
    if (this.reacting) return;
    const m = MOODS[this.mood];
    this.set("lookX", clamp(m.lookX + x));
    this.set("lookY", clamp(m.lookY + y + 0.15 * (this.mood === "calm" ? this.tired : 0)));
  }

  blink(slow = false) {
    this.set("blink", 0.06, slow ? { stiffness: 500, damping: 34 } : BLINK);
    this.after(slow ? 260 : 85, () => this.set("blink", 1));
  }

  doubleBlink() {
    this.blink();
    this.after(240, () => this.blink());
  }

  isAnimatedMood() {
    return ANIMATED_MOODS.includes(this.mood);
  }

  /** Run a reaction, cancelling any reaction already playing. */
  async play(fn: ReactionFn): Promise<void> {
    this.cancelReaction();
    const token = { cancelled: false };
    this.reactionToken = token;
    const timeline: Timeline = {
      sleep: (ms) =>
        new Promise((resolve) => {
          const id = window.setTimeout(() => {
            this.timers.delete(id);
            resolve(!token.cancelled);
          }, ms);
          this.timers.add(id);
        }),
      get cancelled() {
        return token.cancelled;
      },
    };
    try {
      await fn(this, timeline);
    } finally {
      if (this.reactionToken === token) {
        this.reactionToken = null;
        this.pose(this.restingPose());
      }
    }
  }

  cancelReaction() {
    if (!this.reactionToken) return;
    this.reactionToken.cancelled = true;
    this.reactionToken = null;
    this.pose(this.restingPose());
  }

  /** setTimeout that is cleared when the engine is destroyed. */
  after(ms: number, fn: () => void) {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers.clear();
    if (this.reactionToken) this.reactionToken.cancelled = true;
  }
}

function clamp(v: number) {
  return Math.max(-1, Math.min(1, v));
}
