import { describe, expect, it } from "vitest";
import type { SalahDay } from "@/bindings/SalahDay";
import { greeting, phaseAt, tiredness } from "./ambient";
import { GestureRecognizer, reversals, type Gesture, type Sample } from "./gestures";

const C = { x: 400, y: 24 };

/** Feed samples at 60 Hz; return the gestures recognised. */
function feed(points: [number, number, boolean][], start = 1000): Gesture[] {
  const g = new GestureRecognizer(() => C);
  const out: Gesture[] = [];
  points.forEach(([x, y, inside], i) => {
    const r = g.push({ t: start + i * 16, x, y, inside });
    if (r) out.push(r);
  });
  return out;
}

describe("gestures", () => {
  it("recognises petting: slow strokes back and forth over the pill", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i < 80; i++) pts.push([C.x + 20 * Math.sin(i / 5), C.y, true]);
    expect(feed(pts)).toContain("pet");
  });

  it("doesn't call a straight pass a pet", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i < 60; i++) pts.push([C.x - 50 + i * 1.6, C.y, true]);
    expect(feed(pts)).toEqual([]);
  });

  it("treats circling over a wide hover pill as dizzy, not petting", () => {
    // The pill is 300 px wide on hover, so the orbit's sides pass over it.
    const g = new GestureRecognizer(() => C);
    const out: Gesture[] = [];
    for (let i = 0; i < 140; i++) {
      const a = (i / 36) * Math.PI * 2;
      const x = C.x + 70 * Math.cos(a);
      const y = Math.max(0, C.y + 70 * Math.sin(a)); // clamped at the screen's top edge
      const r = g.push({ t: 1000 + i * 14, x, y, inside: Math.abs(x - C.x) < 150 && y < 44 });
      if (r) out.push(r);
    }
    expect(out).toContain("circle");
    expect(out).not.toContain("pet");
  });

  it("recognises circling the eyes (dizzy)", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i < 160; i++) {
      const a = (i / 30) * Math.PI * 2; // a full turn every 30 samples (~0.5 s)
      pts.push([C.x + 80 * Math.cos(a), C.y + 80 * Math.sin(a), false]);
    }
    expect(feed(pts)).toContain("circle");
  });

  it("recognises darting at the pill", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i <= 4; i++) pts.push([C.x + 260 - i * 65, C.y + 200 - i * 50, i === 4]);
    expect(feed(pts)).toContain("rush");
  });

  it("doesn't startle on an ordinary reach for the pill", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i <= 18; i++) pts.push([C.x + 400 - i * 22.2, C.y + 300 - i * 16.7, i === 18]);
    expect(feed(pts)).not.toContain("rush");
  });

  it("recognises shaking (fast and wide)", () => {
    const pts: [number, number, boolean][] = [];
    for (let i = 0; i < 60; i++) pts.push([C.x + 90 * Math.sign(Math.sin(i / 1.2)) * Math.min(1, i / 3), C.y + 80, false]);
    expect(feed(pts)).toContain("shake");
  });

  it("counts reversals but ignores jitter", () => {
    const s: Sample[] = [0, 10, 20, 10, 0, 10, 20, 20.3, 20].map((x, i) => ({ t: i, x, y: 0, inside: true }));
    expect(reversals(s, "x", 7)).toBe(2);
  });
});

describe("ambient", () => {
  const day = (h: number, m: number) => new Date(2026, 10, 7, h, m).getTime();
  const salah: SalahDay = {
    date: "2026-11-07",
    city: "Surat",
    timezone: "Asia/Kolkata",
    slots: [
      { prayer: "fajr", at: day(5, 30), prayedAt: null },
      { prayer: "sunrise", at: day(6, 50), prayedAt: null },
      { prayer: "dhuhr", at: day(12, 30), prayedAt: null },
      { prayer: "asr", at: day(16, 30), prayedAt: null },
      { prayer: "maghrib", at: day(18, 0), prayedAt: null },
      { prayer: "isha", at: day(19, 20), prayedAt: null },
    ],
    nextFajr: day(29, 30),
    sunset: day(18, 0),
    prayedCount: 0,
  };

  it("follows the prayer times through the day", () => {
    expect(phaseAt(day(3, 0), salah)).toBe("late");
    expect(phaseAt(day(5, 10), salah)).toBe("night");
    expect(phaseAt(day(6, 0), salah)).toBe("dawn");
    expect(phaseAt(day(11, 0), salah)).toBe("day");
    expect(phaseAt(day(17, 0), salah)).toBe("golden");
    expect(phaseAt(day(19, 0), salah)).toBe("dusk");
    expect(phaseAt(day(21, 0), salah)).toBe("night");
  });

  it("falls back to the clock without prayer times", () => {
    expect(phaseAt(day(6, 0), null)).toBe("dawn");
    expect(phaseAt(day(13, 0), null)).toBe("day");
    expect(phaseAt(day(23, 0), null)).toBe("night");
  });

  it("gets tired after two hours without a break", () => {
    expect(tiredness(3600)).toBe(0);
    expect(tiredness(3 * 3600)).toBeCloseTo(0.5);
    expect(tiredness(9 * 3600)).toBe(1);
  });

  it("greets by the time of day", () => {
    expect(greeting(day(8, 0), "Zain")).toBe("Good morning, Zain");
    expect(greeting(day(2, 0), "Zain")).toBe("Still up, Zain?");
    expect(greeting(day(15, 0), "")).toBe("Good afternoon");
  });
});
