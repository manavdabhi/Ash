import { describe, expect, it } from "vitest";
import { applyZone, followY, zoneFor, type DockState } from "./dock";

const floating: DockState = { dock: "floating", tucked: false };
const notch: DockState = { dock: "notch", tucked: false };

describe("sliding the pill", () => {
  it("floating: a little up sticks, all the way up tucks", () => {
    expect(zoneFor(floating, -3, 20)).toBe("floating");
    expect(zoneFor(floating, -12, 12)).toBe("notch");
    expect(zoneFor(floating, -20, 2)).toBe("tucked");
    expect(zoneFor(floating, 40, 60)).toBe("floating");
  });
  it("notch: up tucks, down floats", () => {
    expect(zoneFor(notch, -10, 9)).toBe("tucked");
    expect(zoneFor(notch, 10, 30)).toBe("notch");
    expect(zoneFor(notch, 30, 50)).toBe("floating");
  });
  it("tucked: pulling down brings back the same style", () => {
    const t = applyZone(notch, "tucked");
    expect(t).toEqual({ dock: "notch", tucked: true });
    expect(zoneFor(t, 8, 30)).toBe("tucked");
    expect(applyZone(t, zoneFor(t, 20, 40))).toEqual(notch);
  });
  it("follows like elastic when pulled down", () => {
    expect(followY(-10)).toBe(-10);
    expect(followY(30)).toBeLessThan(30);
    expect(followY(5000)).toBeLessThanOrEqual(54);
  });
});
