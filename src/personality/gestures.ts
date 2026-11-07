// Recognises playful cursor gestures around the pill from the cursor samples
// Rust streams while the cursor is near (≈60 Hz). Pure logic, no DOM.
//
//   pet     stroking back and forth over the pill, gently
//   shake   fast, large back-and-forth shaking near the pill
//   circle  orbiting the eyes (two full turns) → dizzy
//   rush    darting at the pill from far away, very fast → startled
//
// "Stare" (cursor resting on the pill) has no samples (the cursor doesn't
// move), so the director detects it with a timer instead.

export interface Sample {
  t: number;
  x: number;
  y: number;
  inside: boolean;
}

export interface Point {
  x: number;
  y: number;
}

export type Gesture = "pet" | "shake" | "circle" | "rush";

const WINDOW_MS = 1400;
const GAP_RESET_MS = 450;

/** Count direction reversals along one axis, ignoring jitter and short wiggles. */
export function reversals(samples: Sample[], axis: "x" | "y", minStroke: number): number {
  let dir = 0;
  let stroke = 0;
  let count = 0;
  for (let i = 1; i < samples.length; i++) {
    const d = samples[i][axis] - samples[i - 1][axis];
    if (Math.abs(d) < 0.8) continue;
    const s = Math.sign(d);
    if (dir === 0 || s === dir) {
      stroke += Math.abs(d);
      dir = s;
    } else {
      if (stroke >= minStroke) count++;
      dir = s;
      stroke = Math.abs(d);
    }
  }
  return count;
}

function pathSpeed(samples: Sample[]): number {
  if (samples.length < 2) return 0;
  let len = 0;
  for (let i = 1; i < samples.length; i++) {
    len += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  }
  const dt = samples[samples.length - 1].t - samples[0].t;
  return dt > 0 ? len / dt : 0;
}

export class GestureRecognizer {
  private samples: Sample[] = [];
  private angle: number | null = null;
  private turned = 0;
  private turnStart = 0;

  /** `center` returns the eyes' centre in the same coordinates as the samples. */
  constructor(private center: () => Point) {}

  reset() {
    this.samples = [];
    this.angle = null;
    this.turned = 0;
  }

  push(s: Sample): Gesture | null {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t - last.t > GAP_RESET_MS) this.reset();
    this.samples.push(s);
    while (this.samples.length && s.t - this.samples[0].t > WINDOW_MS) this.samples.shift();

    const c = this.center();
    const g =
      this.circle(s, c) ??
      this.rush(s, c) ??
      this.shake(s) ??
      // Half an orbit already done: this is circling, not petting.
      (Math.abs(this.turned) > Math.PI ? null : this.pet(s));
    if (g) this.reset();
    return g;
  }

  /** Two full turns around the eyes within four seconds. */
  private circle(s: Sample, c: Point): Gesture | null {
    const r = Math.hypot(s.x - c.x, s.y - c.y);
    if (r < 18 || r > 230) {
      this.angle = null;
      return null;
    }
    const a = Math.atan2(s.y - c.y, s.x - c.x);
    if (this.angle === null) {
      this.angle = a;
      this.turned = 0;
      this.turnStart = s.t;
      return null;
    }
    let d = a - this.angle;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    this.angle = a;
    // Reversing direction starts a new attempt.
    if (this.turned !== 0 && Math.sign(d) !== Math.sign(this.turned) && Math.abs(d) > 0.05) {
      this.turned = 0;
      this.turnStart = s.t;
    }
    this.turned += d;
    if (s.t - this.turnStart > 4000) {
      this.turned = d;
      this.turnStart = s.t;
    }
    return Math.abs(this.turned) >= 4 * Math.PI ? "circle" : null;
  }

  /** Darting at the pill from far away, much faster than a normal reach for it. */
  private rush(s: Sample, c: Point): Gesture | null {
    const recent = this.samples.filter((p) => s.t - p.t <= 200);
    if (recent.length < 2) return null;
    const first = recent[0];
    const d0 = Math.hypot(first.x - c.x, first.y - c.y);
    const d1 = Math.hypot(s.x - c.x, s.y - c.y);
    const dt = Math.max(1, s.t - first.t);
    return d0 > 180 && d1 < 50 && (d0 - d1) / dt > 3.5 ? "rush" : null;
  }

  /** Fast, wide shaking anywhere near the pill. */
  private shake(s: Sample): Gesture | null {
    const recent = this.samples.filter((p) => s.t - p.t <= 1000);
    if (recent.length < 6) return null;
    const flips = Math.max(reversals(recent, "x", 18), reversals(recent, "y", 18));
    return flips >= 5 && pathSpeed(recent) > 1.5 ? "shake" : null;
  }

  /** Gentle, mostly horizontal back-and-forth strokes over the pill itself. */
  private pet(s: Sample): Gesture | null {
    if (!s.inside) return null;
    const over = this.samples.filter((p) => p.inside && s.t - p.t <= 1300);
    if (over.length < 6) return null;
    let ax = 0;
    let ay = 0;
    for (let i = 1; i < over.length; i++) {
      ax += Math.abs(over[i].x - over[i - 1].x);
      ay += Math.abs(over[i].y - over[i - 1].y);
    }
    if (ay > ax * 0.45) return null;
    return reversals(over, "x", 7) >= 3 && pathSpeed(over) < 1.6 ? "pet" : null;
  }
}
