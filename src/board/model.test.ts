import { describe, expect, it } from "vitest";
import { boxOf, colorOf, hits, moved, newBoard, readBoard, scaled, straighten, type Shape, type Stroke } from "./model";

const path = (n: number, f: (t: number) => [number, number]) => Array.from({ length: n }, (_, i) => [...f(i / (n - 1)), 0.5]).flat();
const wobble = (t: number) => Math.sin(t * 40) * 4;

describe("a shape drawn by hand and held", () => {
  it("knows a line, and levels it", () => {
    const l = straighten(path(30, (t) => [100 + t * 600, 300 + t * 12 + wobble(t)]))!;
    expect(l.kind).toBe("line");
    expect(l.y1).toBe(l.y2);
    expect(straighten(path(30, (t) => [100 + t * 600, 100 + t * 500]))).toMatchObject({ kind: "line", x2: 700, y2: 600 });
  });
  it("knows a circle, a box and a triangle", () => {
    const c = straighten(path(60, (t) => [500 + Math.cos(t * 6.2) * 200 + wobble(t), 500 + Math.sin(t * 6.2) * 190]))!;
    expect(c.kind).toBe("ellipse");
    expect(c.x2 - c.x1).toBeCloseTo(c.y2 - c.y1);
    const box = (t: number): [number, number] => (t < 0.3 ? [100 + (t / 0.3) * 600, 100] : t < 0.5 ? [700, 100 + ((t - 0.3) / 0.2) * 300] : t < 0.8 ? [700 - ((t - 0.5) / 0.3) * 600, 400] : [100, 400 - ((t - 0.8) / 0.2) * 296]);
    expect(straighten(path(60, box))).toMatchObject({ kind: "rect" });
    const tri = (t: number): [number, number] => (t < 1 / 3 ? [400 + t * 900, 100 + t * 1200] : t < 2 / 3 ? [700 - (t - 1 / 3) * 1800, 500] : [100 + (t - 2 / 3) * 890, 500 - (t - 2 / 3) * 1190]);
    expect(straighten(path(60, tri))).toMatchObject({ kind: "triangle" });
  });
  it("leaves handwriting alone", () => {
    expect(straighten(path(60, (t) => [100 + t * 300, 300 + Math.sin(t * 25) * 80]))).toBeNull();
    expect(straighten([1, 1, 0.5, 2, 2, 0.5])).toBeNull();
  });
});

describe("things on a board", () => {
  const s: Stroke = { t: "stroke", id: 1, tool: "pen", color: "ink", size: 10, pts: [100, 100, 0.5, 200, 100, 0.5] };
  const r: Shape = { t: "shape", id: 2, kind: "rect", tool: "pen", color: "blue", size: 8, fill: false, x1: 300, y1: 300, x2: 500, y2: 400 };
  it("are found, moved and scaled", () => {
    expect(hits(s, 150, 108)).toBe(true);
    expect(hits(s, 150, 160)).toBe(false);
    expect(hits({ ...s, tool: "eraser" }, 150, 100)).toBe(false);
    expect(hits(r, 400, 350)).toBe(false);
    expect(hits({ ...r, fill: true }, 400, 350)).toBe(true);
    expect(hits(r, 400, 302)).toBe(true);
    expect(boxOf(moved(s, 10, 20))).toEqual({ x: 105, y: 115, w: 110, h: 10 });
    const big = boxOf(scaled(s, 2));
    expect([big.w, big.h]).toEqual([220, 20]);
  });
  it("change colour with the board", () => {
    expect(colorOf("ink", "white")).not.toBe(colorOf("ink", "black"));
    expect(colorOf("#123456", "green")).toBe("#123456");
  });
  it("are read back, and rubbish isn't", () => {
    const b = { ...newBoard("green", 1), items: [s, r] };
    expect(readBoard(JSON.stringify(b))).toEqual(b);
    expect(readBoard("{")).toBeNull();
    expect(readBoard('{"id":"x"}')).toBeNull();
    expect(readBoard('{"id":"x","items":[null,{"t":"virus"}],"kind":"pink"}')).toMatchObject({ kind: "white", items: [] });
  });
});
