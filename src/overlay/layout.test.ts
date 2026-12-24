import { describe, expect, it } from "vitest";
import { edgeRect, hitRect } from "./layout";

const holds = (r: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
const size = { w: 348, h: 44, r: 22 };

describe("the interactive area", () => {
  it("leaves the gap above a floating pill alone", () => {
    expect(holds(hitRect(size, 8, 0), 480, 0)).toBe(false);
    expect(holds(hitRect(size, 8, 0), 480, 30)).toBe(true);
  });
  it("keeps the cursor that called a tucked pill out, resting at the very edge", () => {
    expect(holds(edgeRect(), 480, 0)).toBe(true);
    const out = hitRect(size, 8, 0, true);
    expect(holds(out, 480, 0)).toBe(true);
    expect(holds(out, 480, 8 + 44)).toBe(true);
    expect(holds(out, 480, 8 + 44 + 10)).toBe(false);
  });
});
