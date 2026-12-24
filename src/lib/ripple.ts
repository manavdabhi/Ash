// The light around the island while music plays: a closed ring of "water".
// Every note pushes at its own place (bass at the bottom, treble at the top)
// and every beat drops a stone in at the bottom, whose waves run up both sides
// and meet. Nothing here knows the time of day or a tempo: no sound, no
// movement, and never the same twice.

/** Points around the ring. 0 is the middle of the bottom edge, then clockwise. */
export const POINTS = 96;
/** How strongly a point is pulled to where its note holds it. */
const HOLD = 260;
/** How quickly waves travel along the ring. */
const TENSION = 30_000;
const DRAG = 7;
const STEP = 1 / 240;

export class Ripple {
  readonly h = new Float32Array(POINTS);
  private v = new Float32Array(POINTS);
  /** The whole ring swells with the beat, then settles. */
  swell = 0;
  private side = 1;
  /** How far the current has carried the crests: sound pushes it, silence stops it. */
  private flow = 0;

  /** `force` 0–1. */
  beat(force: number) {
    this.swell = Math.max(this.swell, 0.35 + 0.65 * force);
    // Left and right of the middle by turns, so no two beats look alike.
    this.side = -this.side;
    const at = this.side * 4;
    for (let i = 0; i < POINTS; i++) {
      const d = away(i - at);
      this.v[i] += (9 + 17 * force) * Math.exp((-d * d) / 60);
    }
  }

  /** `note(x)`: how loud it is at x, from 0 (lowest) to 1 (highest). */
  step(dt: number, note: (x: number) => number) {
    const { h, v } = this;
    const pull = new Float32Array(POINTS);
    for (let i = 0; i < POINTS; i++) pull[i] = HOLD * 0.8 * note(Math.abs(away(i)) / (POINTS / 2));
    for (let left = Math.min(dt, 0.1); left > 1e-5; left -= STEP) {
      const t = Math.min(left, STEP);
      for (let i = 0; i < POINTS; i++) {
        const l = h[(i + POINTS - 1) % POINTS];
        const r = h[(i + 1) % POINTS];
        v[i] += (pull[i] - HOLD * h[i] + TENSION * (l + r - 2 * h[i]) - DRAG * v[i]) * t;
      }
      for (let i = 0; i < POINTS; i++) h[i] += v[i] * t;
    }
    this.flow += dt * (3.2 * this.energy() + 9 * this.swell);
    this.swell *= Math.exp(-dt * 6);
  }

  /** Height at `x` (0–1 around the ring), smooth in between; 0 is at rest. `back`: the wave behind. */
  at(x: number, back = false): number {
    const p = (((x % 1) + 1) % 1) * POINTS;
    const i = Math.floor(p);
    const f = p - i;
    const s = f * f * (3 - 2 * f);
    const h = this.h[i % POINTS] * (1 - s) + this.h[(i + 1) % POINTS] * s;
    const high = Math.max(0, Math.min(1.5, h)) + this.swell * 0.3;
    // Crests of three lengths, carried along at different speeds, so they never line up the same way.
    const a = x * 2 * Math.PI;
    const z = back ? -0.8 * this.flow + 2 : this.flow;
    const crest = 0.5 * Math.sin(5 * a - z) + 0.32 * Math.sin(8 * a + 0.73 * z + 1) + 0.18 * Math.sin(13 * a - 1.31 * z + 4);
    return high * (back ? 0.95 + 0.75 * crest : 0.62 + 0.72 * crest);
  }

  /** How much is going on, 0–1. */
  energy(): number {
    let sum = 0;
    for (const h of this.h) sum += Math.abs(h);
    return Math.min(1, (sum / POINTS) * 1.4 + this.swell * 0.6);
  }
}

/** Signed distance from point 0, the short way round. */
function away(i: number): number {
  const d = ((i % POINTS) + POINTS) % POINTS;
  return d > POINTS / 2 ? d - POINTS : d;
}

export interface Shape {
  w: number;
  h: number;
  /** Corner radius above and below. */
  top: number;
  bottom: number;
}

/**
 * `n` places along the outline, evenly spaced, clockwise from the middle of the
 * bottom edge: x, y, and which way is out (nx, ny). The origin is the top centre.
 */
export function outline(s: Shape, n: number, out = new Float32Array(n * 4)): Float32Array {
  const most = Math.min(s.w / 2, s.h / 2);
  const b = Math.max(0, Math.min(s.bottom, most));
  const t = Math.max(0, Math.min(s.top, most));
  const x = s.w / 2;
  const q = Math.PI / 2;
  // Straight edges [length, from x, from y, dx, dy] and corners [length, centre x, centre y, radius, start angle].
  const parts: ["line" | "arc", number, number, number, number, number][] = [
    ["line", x - b, 0, s.h, -1, 0],
    ["arc", b * q, -x + b, s.h - b, b, q],
    ["line", s.h - b - t, -x, s.h - b, 0, -1],
    ["arc", t * q, -x + t, t, t, 2 * q],
    ["line", s.w - 2 * t, -x + t, 0, 1, 0],
    ["arc", t * q, x - t, t, t, 3 * q],
    ["line", s.h - b - t, x, t, 0, 1],
    ["arc", b * q, x - b, s.h - b, b, 0],
    ["line", x - b, x - b, s.h, -1, 0],
  ];
  const total = parts.reduce((a, p) => a + p[1], 0);
  let part = 0;
  let before = 0;
  for (let i = 0; i < n; i++) {
    const at = (i / n) * total;
    while (part < parts.length - 1 && at > before + parts[part][1]) before += parts[part++][1];
    const [kind, len, a, bb, c, d] = parts[part];
    const o = i * 4;
    if (kind === "line") {
      const u = at - before;
      out[o] = a + c * u;
      out[o + 1] = bb + d * u;
      out[o + 2] = d;
      out[o + 3] = -c;
    } else {
      const angle = d + (len ? (at - before) / len : 0) * q;
      out[o + 2] = Math.cos(angle);
      out[o + 3] = Math.sin(angle);
      out[o] = a + c * out[o + 2];
      out[o + 1] = bb + c * out[o + 3];
    }
  }
  return out;
}
