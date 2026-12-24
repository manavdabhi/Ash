import { describe, expect, it } from "vitest";
import { calculate, formatNumber } from "./calc";

describe("calculator", () => {
  it.each([
    ["1500 × 12%", 180],
    ["1500 x 12% =", 180],
    ["12% of 1500", 180],
    ["200 + 10%", 220],
    ["(4+5)^2 / 3", 27],
    ["2,500.50 - 500", 2000.5],
    ["-3 + 5", 2],
    ["2^3^2", 512],
    ["-2^2", -4],
    ["0.1+0.2", 0.30000000000000004],
  ])("%s", (src, want) => expect(calculate(src)).toBeCloseTo(want, 9));
  it.each(["", "42", "hello", "5 +", "1/0", "call at 5", "2024-", "(1+2", "exam 3-4"])("not maths: %s", (src) =>
    expect(calculate(src)).toBeNull(),
  );
  it("formats", () => {
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(1234567.5)).toBe("1,234,567.5");
  });
});
