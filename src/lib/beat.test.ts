import { describe, expect, it } from "vitest";
import { bars } from "./beat";

describe("equaliser bars", () => {
  it("stay within the bar and change from beat to beat", () => {
    for (let b = 0; b < 200; b++) {
      const now = bars(b);
      expect(now).toHaveLength(4);
      for (const h of now) {
        expect(h).toBeGreaterThanOrEqual(0.28);
        expect(h).toBeLessThanOrEqual(1);
      }
      expect(now).not.toEqual(bars(b + 1));
    }
  });
});
