import { describe, expect, it } from "vitest";
import { arrange, GAP, grid, type Place } from "./wall";

const apart = (a: Place, b: Place) => a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;
const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`);

describe("the video wall", () => {
  it("fits up to nine videos without overlap, in both layouts and at any size", () => {
    for (const [w, h] of [[940, 500], [1500, 720], [560, 380]]) {
      for (const layout of ["grid", "stage"] as const) {
        for (let n = 1; n <= 9; n++) {
          const p = arrange(ids(n), "v1", layout, w, h);
          expect(p).toHaveLength(n);
          for (const a of p) {
            expect(a.w).toBeGreaterThan(40);
            expect(a.h).toBeGreaterThan(30);
            expect(a.x).toBeGreaterThanOrEqual(-0.01);
            expect(a.x + a.w).toBeLessThanOrEqual(w + 0.01);
            expect(a.y + a.h).toBeLessThanOrEqual(h + 0.01);
          }
          p.forEach((a, i) => p.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
        }
      }
    }
  });
  it("gives the chosen one the most room", () => {
    const p = arrange(ids(4), "v2", "stage", 940, 500);
    const area = (a: Place) => a.w * a.h;
    expect(Math.max(...p.map(area))).toBe(area(p[2]));
    expect(p[2].x).toBe(0);
  });
  it("puts two side by side", () => {
    const [a, b] = grid(2, { x: 0, y: 0, w: 940, h: 500 });
    expect(b.x).toBeCloseTo(a.w + GAP);
    expect(a.y).toBe(b.y);
  });
});
