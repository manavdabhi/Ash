import { describe, expect, it } from "vitest";
import { indexAt, rowAt, wrap } from "./paper";

const mono = (s: string) => s.length * 10;
const lines = (t: string, cols: number) => wrap(t, cols * 10, mono).map((r) => t.slice(r.start, r.end));

describe("the typewriter's paper", () => {
  it("breaks at words, keeps every character and every empty line", () => {
    expect(lines("Hello World,\nThis is Ash", 40)).toEqual(["Hello World,", "This is Ash"]);
    expect(lines("one two three", 8)).toEqual(["one two ", "three"]);
    expect(lines("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
    expect(lines("", 10)).toEqual([""]);
    expect(lines("a\n\nb\n", 10)).toEqual(["a", "", "b", ""]);
    const t = "The quick  brown fox jumps over a pneumonoultramicroscopic dog.";
    for (let cols = 3; cols < 40; cols++) {
      expect(lines(t, cols).join("")).toBe(t);
      for (const l of lines(t, cols)) expect(l.trimEnd().length).toBeLessThanOrEqual(cols);
    }
  });

  it("lets spaces hang over the edge instead of starting a line with them", () => {
    expect(lines("abcd   ef", 4)).toEqual(["abcd   ", "ef"]);
  });

  it("never cuts an emoji in half", () => {
    for (const l of lines("😀😀😀😀", 3)) expect(l.length % 2).toBe(0);
  });

  it("finds the caret's row and the letter under the mouse", () => {
    const t = "one two three\nx";
    const rows = wrap(t, 80, mono);
    expect(rowAt(rows, 0)).toBe(0);
    expect(rowAt(rows, 8)).toBe(1); // where it wrapped: the next line
    expect(rowAt(rows, 13)).toBe(1);
    expect(rowAt(rows, 14)).toBe(2);
    expect(indexAt(t, rows[1], 0, mono)).toBe(8);
    expect(indexAt(t, rows[1], 24, mono)).toBe(10);
    expect(indexAt(t, rows[1], 999, mono)).toBe(13);
  });
});
