import { describe, expect, it } from "vitest";
import { BANDS, everyNth, MusicMotion, strength } from "./music";

const quiet = { bands: Array(BANDS).fill(0), level: 0, beat: 0 };
const loud = { bands: Array(BANDS).fill(90), level: 90, beat: 0 };

/** Runs `ms` at `hz`, with sound frames 50 times a second. */
function run(m: MusicMotion, ms: number, hz: number, sound: (t: number) => typeof loud | null, from = 0, each?: (t: number) => void) {
  let next = from;
  for (let t = from; t < from + ms; t += 1000 / hz) {
    for (; next <= t; next += 20) {
      const f = sound(next);
      if (f) m.hear(f, next);
    }
    m.step(1 / hz, t);
    each?.(t);
  }
}

describe("music motion", () => {
  it("tells soft beats from hard ones", () => {
    const beat = (hit: number, bass: number) => strength({ bands: Array(BANDS).fill(bass), level: 50, beat: hit });
    expect(beat(57, 58)).toBeLessThan(0.1);
    expect(beat(75, 78)).toBeGreaterThan(0.4);
    expect(beat(75, 78)).toBeLessThan(0.6);
    expect(beat(100, 100)).toBe(1);
  });

  it("follows the sound up quickly and down softly", () => {
    const m = new MusicMotion();
    m.hear({ ...quiet, level: 1 }, 0);
    run(m, 60, 72, () => loud);
    expect(m.bar(0, 4)).toBeGreaterThan(0.65);
    const top = m.bar(0, 4);
    run(m, 60, 72, () => ({ ...quiet, level: 1 }), 60);
    expect(m.bar(0, 4)).toBeLessThan(top);
    expect(m.bar(0, 4)).toBeGreaterThan(0.2);
  });

  it("moves in small steps, never in jumps", () => {
    const m = new MusicMotion();
    let prev = [m.nod, m.lean];
    run(m, 4000, 72, (t) => ({ ...loud, beat: t % 500 === 0 ? 100 : 0 }), 0, () => {
      expect(Math.abs(m.nod - prev[0])).toBeLessThan(0.3);
      expect(Math.abs(m.lean - prev[1])).toBeLessThan(0.2);
      prev = [m.nod, m.lean];
    });
  });

  it("nods on the beat, the same at any refresh rate", () => {
    const peak = (hz: number) => {
      const m = new MusicMotion();
      let best = 0;
      let at = 0;
      run(m, 400, hz, (t) => ({ ...loud, beat: t === 100 ? 100 : 0 }), 0, (t) => {
        if (m.nod > best) [best, at] = [m.nod, t];
      });
      return { best, at };
    };
    for (const hz of [30, 60, 144]) {
      expect(peak(hz).best).toBeGreaterThan(0.4);
      expect(peak(hz).at - 100).toBeLessThan(110);
    }
  });

  it("keeps dancing when nothing can be heard", () => {
    const m = new MusicMotion();
    const seen: number[] = [];
    run(m, 5000, 60, () => null, 5000, () => seen.push(m.bar(1, 4)));
    expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(0.25);
    expect(new Set(seen.slice(60).map((v) => v.toFixed(4))).size).toBeGreaterThan(100);
  });

  it("draws at an even pace on any display", () => {
    const n = (hz: number, saving = false) => everyNth(1000 / hz, saving);
    expect([60, 75, 120, 144, 165, 240].map((h) => n(h))).toEqual([1, 1, 2, 2, 2, 4]);
    expect([60, 144].map((h) => n(h, true))).toEqual([2, 4]);
  });
});
