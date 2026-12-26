import { describe, expect, it } from "vitest";
import { MODULES } from "@/store/ui";
import { cardSize, DOCK, edgeRect, hitRect, roomFor, withDock, WINDOW_H, WINDOW_W } from "./layout";

const holds = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const size = { w: 348, h: 44, r: 22 };

describe("the interactive area", () => {
  it("leaves the gap above a floating pill alone", () => {
    expect(holds(hitRect(size, 8, 0), 520, 0)).toBe(false);
    expect(holds(hitRect(size, 8, 0), 520, 30)).toBe(true);
  });
  it("keeps the cursor that called a tucked pill out, resting at the very edge", () => {
    expect(holds(edgeRect(), 520, 0)).toBe(true);
    const out = hitRect(size, 8, 0, true);
    expect(holds(out, 520, 0)).toBe(true);
    expect(holds(out, 520, 8 + 44)).toBe(true);
    expect(holds(out, 520, 8 + 44 + 10)).toBe(false);
  });
});

describe("cards and the bar under them", () => {
  const win = { w: WINDOW_W, h: WINDOW_H };
  it("fit the window at every size setting, and are wider than the bar", () => {
    for (const scale of [0.8, 1, 1.15]) {
      for (const id of MODULES) {
        const c = cardSize(id, { win, scale });
        const all = withDock({ w: c.w * scale, h: c.h * scale, r: 0 }, scale);
        expect(all.h + 8).toBeLessThanOrEqual(WINDOW_H);
        expect(all.w).toBeLessThanOrEqual(WINDOW_W);
        expect(c.w).toBeGreaterThanOrEqual(DOCK.w);
      }
    }
  });
  it("fill the screen only where that makes sense", () => {
    const screen = { w: 1536, h: 816 };
    const room = roomFor(screen, 1);
    expect(cardSize("type", { win: screen, full: true })).toEqual({ w: Math.floor(room.w), h: Math.floor(room.h) });
    expect(cardSize("home", { win: screen, full: true }).h).toBeLessThan(260);
  });
});
