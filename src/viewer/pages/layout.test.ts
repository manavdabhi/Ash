import { describe, expect, it } from "vitest";
import { column, layout, mixed, pageAt, spotAt, yOf } from "./layout";

const chapter = [
  { w: 800, h: 1200 },
  { w: 1000, h: 1500 },
  { w: 1650, h: 1200 },
  { w: 690, h: 4000 },
  { w: 800, h: 1200 },
];

describe("a chapter with pages of different sizes", () => {
  it("reads as one even column", () => {
    const l = layout(chapter, "comic", 1, 900, 480);
    const col = column(900);
    for (const i of [0, 1, 3, 4]) expect(l.places[i].w).toBeCloseTo(col);
    // No gaps, no overlaps, each in its own shape.
    for (let i = 1; i < 5; i++) expect(l.places[i].top).toBeCloseTo(l.places[i - 1].top + l.places[i - 1].h);
    l.places.forEach((p, i) => expect(p.w / p.h).toBeCloseTo(chapter[i].w / chapter[i].h));
    // The double page is larger, and still fits.
    expect(l.places[2].w).toBeGreaterThan(col * 1.5);
    expect(l.places[2].w).toBeLessThanOrEqual(900);
    for (const p of l.places) expect(p.left + p.w / 2).toBeCloseTo(l.width / 2);
    expect(l.places.map((p) => p.odd)).toEqual([false, true, true, true, true]);
    expect(mixed(chapter)).toBe(true);
    expect(mixed([chapter[0], chapter[0]])).toBe(false);
  });
  it("fits whole pages, also two by two and right to left", () => {
    for (const p of layout(chapter, "whole", 1, 900, 480).places) expect(p.h <= 464.01 && p.w <= 884.01).toBe(true);
    const five = Array(5).fill({ w: 800, h: 1200 });
    const b = layout(five, "book", 1, 900, 480);
    expect(b.places.map((p) => p.top)).toEqual([8, 488, 488, 968, 968]);
    expect(b.places[1].left).toBeLessThan(b.places[2].left);
    const r = layout(five, "book", 1, 900, 480, true);
    expect(r.places[1].left).toBeGreaterThan(r.places[2].left);
    // A double page never shares.
    expect(new Set(layout(chapter, "book", 1, 900, 480).places.map((p) => Math.floor(p.top / 480))).size).toBe(4);
  });
  it("keeps your place when the zoom changes", () => {
    const a = layout(chapter, "comic", 1, 900, 480);
    const b = layout(chapter, "comic", 1.7, 1400, 900);
    const s = spotAt(a.places, a.places[3].top + a.places[3].h / 4);
    expect(s.page).toBe(3);
    expect(yOf(b.places, s)).toBeCloseTo(b.places[3].top + b.places[3].h / 4);
    expect(pageAt(a.places, -5)).toBe(0);
    expect(pageAt(a.places, 1e9)).toBe(4);
  });
});
