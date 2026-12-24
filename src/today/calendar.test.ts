import { describe, expect, it } from "vitest";
import type { Reminder } from "@/bindings/Reminder";
import { monthGrid, on } from "./calendar";

const r = (due: Date, repeat: Reminder["repeat"] = "none"): Reminder => ({ id: 1, kind: "reminder", title: "x", dueAt: +due, repeat, done: false });

describe("calendar", () => {
  it("places reminders and their repeats", () => {
    const due = new Date(2026, 11, 23, 18, 0);
    expect(on(r(due), new Date(2026, 11, 23))).toBe(true);
    expect(on(r(due), new Date(2026, 11, 24))).toBe(false);
    expect(on(r(due, "daily"), new Date(2026, 11, 24))).toBe(true);
    expect(on(r(due, "daily"), new Date(2026, 11, 22))).toBe(false);
    expect(on(r(due, "weekly"), new Date(2026, 11, 30))).toBe(true);
    expect(on(r(due, "yearly"), new Date(2027, 11, 23))).toBe(true);
  });
  it("lays out months from Monday", () => {
    const g = monthGrid(new Date(2026, 11, 5));
    expect(g[0]).toEqual(new Date(2026, 10, 30));
    expect(g.length % 7).toBe(0);
    expect(g.at(-1)! >= new Date(2026, 11, 31)).toBe(true);
  });
});
