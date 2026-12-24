// Everything that moves with the music. Rust listens to the speakers and sends
// 50 small frames a second (bands and beats); here they become smooth motion,
// drawn on every screen refresh by writing styles directly, without React.
//
// If the sound can't be heard (music on a TV, no speakers), a made-up but
// lively rhythm takes over, so the bars never freeze while a song plays.

import { useEffect, useRef } from "react";
import type { SoundFrame } from "@/bindings/SoundFrame";
import { isHidden } from "@/overlay/sight";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { api, EV, on } from "./backend";

export const BANDS = 16;
/** Heard nothing for this long: make a rhythm up. */
const DEAF_MS = 1500;
/** The made-up rhythm: 108 beats a minute. */
const TEMPO_MS = 555;

/** The moving parts, each 0–1 unless noted. */
export class MusicMotion {
  readonly bands = new Float32Array(BANDS);
  /** Jumps to 1 on a beat, then falls away. */
  pulse = 0;
  /** How far the head is down (−1…1, springy). */
  nod = 0;
  /** How far it leans, alternating with the beats (−1…1). */
  lean = 0;
  /** Beats so far, and how hard the last one hit (0–1). */
  beats = 0;
  force = 0;

  private target = new Float32Array(BANDS);
  private nodSpeed = 0;
  private leanSpeed = 0;
  private side = 1;
  private heard = -Infinity;
  private made = 0;
  private nextBeat = 0;

  hear(f: SoundFrame, now: number) {
    if (f.level > 0) this.heard = now;
    for (let i = 0; i < BANDS; i++) this.target[i] = (f.bands[i] ?? 0) / 100;
    if (f.beat > 0) this.hit(f.beat / 100, strength(f));
  }

  /** 1 while real sound is heard, 0 once the rhythm is made up. */
  get real() {
    return 1 - this.made;
  }

  private hit(force: number, strong = force) {
    this.beats++;
    this.force = strong;
    this.pulse = Math.max(this.pulse, 0.55 + 0.45 * force);
    this.nodSpeed += 13 * (0.5 + 0.5 * force);
    this.side = -this.side;
  }

  step(dt: number, now: number) {
    const deaf = now - this.heard > DEAF_MS;
    // Ease over to the made-up rhythm and back.
    this.made += ((deaf ? 1 : 0) - this.made) * (1 - Math.exp(-dt * 6));
    if (deaf && now >= this.nextBeat) {
      if (this.nextBeat) this.hit(0.5);
      this.nextBeat = now + TEMPO_MS;
    }
    for (let i = 0; i < BANDS; i++) {
      let t = this.target[i];
      if (this.made > 0.001) t += (invented(i, now, this.pulse) - t) * this.made;
      // Up with the sound, down a little slower: how the ear hears it.
      const speed = t > this.bands[i] ? 42 : 10;
      this.bands[i] += (t - this.bands[i]) * (1 - Math.exp(-dt * speed));
    }
    this.pulse *= Math.exp(-dt * 6.5);
    // Two springs, in small steps so they behave at any frame rate.
    for (let left = Math.min(dt, 0.1); left > 1e-5; ) {
      const h = Math.min(left, 1 / 240);
      this.nodSpeed += (-190 * this.nod - 15 * this.nodSpeed) * h;
      this.nod += this.nodSpeed * h;
      this.leanSpeed += (60 * (this.side * 0.9 - this.lean) - 11 * this.leanSpeed) * h;
      this.lean += this.leanSpeed * h;
      left -= h;
    }
    this.nod = Math.max(-1, Math.min(1, this.nod));
  }

  /** How loud it is at `x`, from 0 (lowest notes) to 1 (highest). */
  note(x: number): number {
    const p = Math.max(0, Math.min(1, x)) * (BANDS - 1);
    const i = Math.min(BANDS - 2, Math.floor(p));
    const v = this.bands[i] + (this.bands[i + 1] - this.bands[i]) * (p - i);
    return v * v;
  }

  /** `n` bars out of the bands, low notes left; never quite flat. */
  bar(i: number, n: number): number {
    const from = Math.floor((i * BANDS) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * BANDS) / n));
    let max = 0;
    let sum = 0;
    for (let b = from; b < to; b++) {
      max = Math.max(max, this.bands[b]);
      sum += this.bands[b];
    }
    const v = 0.55 * max + (0.45 * sum) / (to - from);
    // A little contrast, so loud songs dance too instead of standing full.
    return 0.14 + 0.86 * Math.pow(v, 1.5);
  }
}

/** 0–1: how sudden the beat is, and how loud its bass is for this song. */
export function strength(f: SoundFrame): number {
  const part = (v: number) => Math.max(0, Math.min(1, (v - 55) / 45));
  return 0.5 * part(f.beat) + 0.5 * part(Math.max(...f.bands.slice(0, 4)));
}

function invented(i: number, now: number, pulse: number): number {
  const t = now / 1000;
  const wave = Math.sin(t * (3.1 + (i % 5) * 0.83) + i * 1.7) + Math.sin(t * (5.3 + (i % 3) * 1.21) + i * 2.9);
  const low = Math.max(0, 1 - i / 6);
  return Math.min(1, 0.5 + 0.16 * wave + 0.42 * pulse * low);
}

// ───────────── one loop for everything ─────────────

/** `dt`: seconds since the last frame. */
type Draw = (m: MusicMotion, dt: number) => void;

const motion = new MusicMotion();
const draws = new Set<Draw>();
let raf = 0;
let last = 0;
let odd = 0;
let gap = 1000 / 60;
let acc = 0;
let off: (() => void)[] = [];
let quit: number | undefined;

/** Draw every nth refresh: always evenly spaced, never fewer than ~60 a second (~30 while saving power). */
export function everyNth(refreshMs: number, saving: boolean): number {
  const hz = 1000 / refreshMs;
  return Math.max(1, Math.floor((hz + 4) / (saving ? 30 : 60)));
}

function frame(t: number) {
  raf = requestAnimationFrame(frame);
  // The display's own rhythm, ignoring hiccups.
  const d = t - last;
  if (last && d > 2 && d < 40) gap += (Math.min(d, gap * 2) - gap) * 0.05;
  last = t;
  acc += Math.min(d, 100);
  odd = (odd + 1) % everyNth(gap, useData.getState().system.saving);
  if (odd) return;
  const dt = acc / 1000;
  motion.step(dt, performance.now());
  acc = 0;
  draws.forEach((fn) => fn(motion, dt));
}

function start() {
  window.clearTimeout(quit);
  quit = undefined;
  if (raf) return;
  last = 0;
  acc = 0;
  const ask = () => api.soundLive(true).catch(() => {});
  off = [on<SoundFrame>(EV.sound, (f) => motion.hear(f, performance.now())), on(EV.wake, ask)];
  ask();
  raf = requestAnimationFrame(frame);
}

function stop() {
  // The bars move from one place to another when the island opens: don't stop for that.
  quit = window.setTimeout(() => {
    quit = undefined;
    cancelAnimationFrame(raf);
    raf = 0;
    off.forEach((f) => f());
    off = [];
    api.soundLive(false).catch(() => {});
  }, 400);
}

/** Calls `draw` on every frame while `on`. Write styles in it, not state. */
export function useMusic(active: boolean, draw: Draw) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    if (!active) return;
    const fn: Draw = (m, dt) => latest.current(m, dt);
    draws.add(fn);
    start();
    return () => {
      draws.delete(fn);
      if (draws.size === 0) stop();
    };
  }, [active]);
}

/** Stand still: out of sight, or less motion was asked for. */
export function useStill(): boolean {
  const tucked = useData((s) => s.settings?.general.tucked ?? false);
  const hidden = useUi((s) => isHidden(s.mode, s.peek, tucked, !!s.slide));
  const still = useData((s) => !s.visible || (s.settings?.appearance.reduceMotion ?? false));
  return still || hidden;
}
