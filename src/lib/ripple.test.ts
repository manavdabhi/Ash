import { describe, expect, it } from "vitest";
import { outline, POINTS, Ripple } from "./ripple";

const run = (r: Ripple, secs: number, note: (x: number) => number = () => 0, each?: (t: number) => void) => {
  for (let t = 0; t < secs; t += 1 / 60) {
    r.step(1 / 60, note);
    each?.(t);
  }
};
const top = (r: Ripple) => Math.max(...r.h.map(Math.abs));

describe("the light around the island", () => {
  it("lies still without sound", () => {
    const r = new Ripple();
    run(r, 3);
    expect(top(r)).toBe(0);
    expect(r.energy()).toBe(0);
  });

  it("jumps on a beat, sends waves up both sides, and settles", () => {
    const r = new Ripple();
    r.beat(1);
    run(r, 0.05);
    expect(r.h[0]).toBeGreaterThan(0.2);
    expect(Math.abs(r.h[POINTS / 2])).toBeLessThan(0.02);
    let upThere = 0;
    run(r, 0.6, undefined, () => (upThere = Math.max(upThere, Math.abs(r.h[POINTS / 2]))));
    expect(upThere).toBeGreaterThan(0.05);
    run(r, 2);
    expect(top(r)).toBeLessThan(0.02);
  });

  it("flows with the sound and stops with it", () => {
    const r = new Ripple();
    const line = () => Array.from({ length: 50 }, (_, i) => r.at(i / 50) / Math.max(1e-6, r.at(0.013)));
    run(r, 1, () => 0.6);
    const a = line();
    run(r, 0.3, () => 0.6);
    expect(Math.max(...line().map((v, i) => Math.abs(v - a[i])))).toBeGreaterThan(0.1);
    // Closed: no seam where the ring meets itself.
    expect(Math.abs(r.at(0) - r.at(0.99999))).toBeLessThan(0.01);
    run(r, 4);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => r.at(i / 50)))).toBeLessThan(0.01);
  });

  it("recovers from bad numbers", () => {
    const r = new Ripple();
    r.beat(NaN);
    run(r, 0.5);
    r.beat(1);
    run(r, 0.05);
    expect(r.at(0.02)).toBeGreaterThan(0.1);
  });

  it("makes waves as big as the beat is strong", () => {
    const wave = (force: number) => {
      const r = new Ripple();
      let most = 0;
      r.beat(force);
      run(r, 0.6, undefined, () => (most = Math.max(most, ...Array.from({ length: 60 }, (_, i) => r.at(i / 60)))));
      return most;
    };
    expect(wave(0.5)).toBeGreaterThan(wave(0.1) * 1.5);
    expect(wave(1)).toBeGreaterThan(wave(0.5) * 1.4);
  });

  it("follows the notes: bass below, treble above", () => {
    const r = new Ripple();
    run(r, 1.5, (x) => (x < 0.25 ? 1 : 0));
    expect(r.h[0]).toBeGreaterThan(0.4);
    expect(r.h[POINTS / 2]).toBeLessThan(0.1);
  });

  it("stays calm at any frame rate and with loud music", () => {
    for (const hz of [30, 60, 144]) {
      const r = new Ripple();
      let most = 0;
      for (let i = 0; i < hz * 10; i++) {
        if (i % Math.round(hz / 2.4) === 0) r.beat(1);
        r.step(1 / hz, () => 1);
        most = Math.max(most, top(r));
      }
      expect(most).toBeLessThan(2.5);
      expect(Number.isFinite(most)).toBe(true);
    }
  });

  // Real PCs draw unevenly. This once built up into spikes, then nothing at all.
  it("stays smooth for minutes, however uneven the frames", () => {
    for (const ms of [7, 14, 17, 33, 50, 120]) {
      const r = new Ripple();
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      let most = 0;
      let jag = 0;
      let next = 0;
      for (let t = 0; t < 120_000; ) {
        const dt = ms * (0.6 + 0.8 * random());
        t += dt;
        if (t > next) {
          r.beat(1);
          next = t + 500;
        }
        // One band shouting beside silent ones, as in a simple song.
        r.step(dt / 1000, (x) => (x > 0.3 && x < 0.4 ? 1 : 0));
        most = Math.max(most, top(r));
        for (let i = 0; i < POINTS; i++) jag = Math.max(jag, Math.abs(r.h[i] - (r.h[(i + 1) % POINTS] + r.h[(i + POINTS - 1) % POINTS]) / 2));
      }
      expect(most, `${ms} ms`).toBeLessThan(2);
      expect(jag, `${ms} ms`).toBeLessThan(0.12);
    }
  });
});

describe("the outline", () => {
  it("runs along the island's edge, pointing out", () => {
    const s = { w: 184, h: 32, top: 16, bottom: 16 };
    const o = outline(s, 200);
    expect([o[0], o[1], o[2], o[3]].map((v) => Math.round(v) + 0)).toEqual([0, 32, 0, 1]);
    let gap = 0;
    for (let i = 0; i < 200; i++) {
      const j = ((i + 1) % 200) * 4;
      gap = Math.max(gap, Math.hypot(o[j] - o[i * 4], o[j + 1] - o[i * 4 + 1]));
      expect(Math.abs(o[i * 4])).toBeLessThanOrEqual(92.01);
      expect(o[i * 4 + 1]).toBeGreaterThanOrEqual(-0.01);
      expect(o[i * 4 + 1]).toBeLessThanOrEqual(32.01);
      expect(Math.hypot(o[i * 4 + 2], o[i * 4 + 3])).toBeCloseTo(1, 4);
      // Out means away from the middle.
      expect(o[i * 4] * o[i * 4 + 2] + (o[i * 4 + 1] - 16) * o[i * 4 + 3]).toBeGreaterThan(0);
    }
    expect(gap).toBeLessThan(2.3);
  });
});
