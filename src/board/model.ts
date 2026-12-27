// What's on a board. Everything is in the board's own measure (1920×1080), so
// it looks the same small, on the whole screen and on paper.

export const BW = 1920;
export const BH = 1080;

export type BoardKind = "white" | "green" | "black";
export type Paper = "plain" | "grid" | "lines" | "dots";
/** What draws. On the dark boards each is a kind of chalk. */
export type Pen = "pen" | "fine" | "wide";
export type Eraser = "eraser" | "duster";
export type ShapeKind = "line" | "arrow" | "rect" | "ellipse" | "triangle" | "star";
export type Tool = Pen | Eraser | "shape" | "text" | "select" | "laser";

/** x, y, pressure (0–1) one after the other. */
export type Points = number[];

export interface Stroke {
  t: "stroke";
  id: number;
  tool: Pen | Eraser;
  color: string;
  size: number;
  pts: Points;
}
export interface Shape {
  t: "shape";
  id: number;
  kind: ShapeKind;
  tool: Pen;
  color: string;
  size: number;
  fill: boolean;
  /** From corner to corner (a line: from end to end). */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface Words {
  t: "text";
  id: number;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
}
export interface Picture {
  t: "image";
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}
export type Item = Stroke | Shape | Words | Picture;

export interface Board {
  id: string;
  name: string;
  kind: BoardKind;
  paper: Paper;
  items: Item[];
  updatedAt: number;
}

/**
 * Colours by name: the same drawing works on every board. "ink" is black on a
 * white one and white on the others. Anything beginning with # is that colour.
 */
export const COLORS: Record<string, [marker: string, chalk: string]> = {
  ink: ["#1c1b22", "#f4f1e8"],
  blue: ["#1d5fe0", "#8fc3f7"],
  red: ["#e0312f", "#f79a94"],
  green: ["#12924b", "#a5e0a3"],
  orange: ["#f27a12", "#fbc284"],
  yellow: ["#f5c400", "#fbeb8f"],
  purple: ["#7c3aed", "#cdb4fb"],
  pink: ["#e0389a", "#f9b4d8"],
};

export const colorOf = (name: string, kind: BoardKind) => (name.startsWith("#") ? name : (COLORS[name] ?? COLORS.ink)[kind === "white" ? 0 : 1]);

/** Widths to choose from, by what they're for. */
export const SIZES: Record<Pen | Eraser | "shape" | "text", number[]> = {
  pen: [6, 11, 18, 30],
  fine: [2.5, 4, 6, 9],
  wide: [26, 42, 64, 96],
  eraser: [18, 34, 60, 100],
  duster: [90, 140, 210, 300],
  shape: [4, 8, 14, 24],
  text: [32, 48, 76, 120],
};

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function boxOf(i: Item): Box {
  if (i.t === "image") return { x: i.x, y: i.y, w: i.w, h: i.h };
  if (i.t === "text") {
    const lines = i.text.split("\n");
    return { x: i.x, y: i.y, w: Math.max(...lines.map((l) => l.length)) * i.size * 0.52 + 8, h: lines.length * i.size * 1.3 };
  }
  if (i.t === "shape") {
    const s = i.size / 2;
    return { x: Math.min(i.x1, i.x2) - s, y: Math.min(i.y1, i.y2) - s, w: Math.abs(i.x2 - i.x1) + i.size, h: Math.abs(i.y2 - i.y1) + i.size };
  }
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let n = 0; n < i.pts.length; n += 3) {
    x0 = Math.min(x0, i.pts[n]);
    x1 = Math.max(x1, i.pts[n]);
    y0 = Math.min(y0, i.pts[n + 1]);
    y1 = Math.max(y1, i.pts[n + 1]);
  }
  const s = i.size / 2;
  return { x: x0 - s, y: y0 - s, w: x1 - x0 + i.size, h: y1 - y0 + i.size };
}

const toLine = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const l = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l)) : 0;
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
};

/** Is this thing under the cursor? */
export function hits(i: Item, x: number, y: number, slack = 12): boolean {
  if (i.t === "stroke") {
    if (i.tool === "eraser" || i.tool === "duster") return false;
    const reach = i.size / 2 + slack;
    if (i.pts.length < 6) return Math.hypot(x - i.pts[0], y - i.pts[1]) < reach;
    for (let n = 3; n < i.pts.length; n += 3) if (toLine(x, y, i.pts[n - 3], i.pts[n - 2], i.pts[n], i.pts[n + 1]) < reach) return true;
    return false;
  }
  if (i.t === "shape" && !i.fill) {
    const reach = i.size / 2 + slack;
    if (i.kind === "line" || i.kind === "arrow") return toLine(x, y, i.x1, i.y1, i.x2, i.y2) < reach;
    const o = outline(i);
    for (let n = 1; n < o.length; n++) if (toLine(x, y, o[n - 1][0], o[n - 1][1], o[n][0], o[n][1]) < reach) return true;
    return false;
  }
  const b = boxOf(i);
  return x >= b.x - 4 && x <= b.x + b.w + 4 && y >= b.y - 4 && y <= b.y + b.h + 4;
}

/** The line around a shape. */
export function outline(s: Pick<Shape, "kind" | "x1" | "y1" | "x2" | "y2">): [number, number][] {
  const { x1, y1, x2, y2 } = s;
  const [cx, cy, rx, ry] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2];
  switch (s.kind) {
    case "line":
    case "arrow":
      return [
        [x1, y1],
        [x2, y2],
      ];
    case "rect":
      return [
        [x1, y1],
        [x2, y1],
        [x2, y2],
        [x1, y2],
        [x1, y1],
      ];
    case "triangle":
      return [
        [cx, y1],
        [x2, y2],
        [x1, y2],
        [cx, y1],
      ];
    case "star":
      return Array.from({ length: 11 }, (_, n) => {
        const a = -Math.PI / 2 + (n * Math.PI) / 5;
        const r = n % 2 ? 0.42 : 1;
        return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r];
      });
    case "ellipse":
      return Array.from({ length: 65 }, (_, n) => [cx + Math.cos((n / 32) * Math.PI) * rx, cy + Math.sin((n / 32) * Math.PI) * ry]);
  }
}

export function moved(i: Item, dx: number, dy: number): Item {
  if (i.t === "stroke") return { ...i, pts: i.pts.map((v, n) => (n % 3 === 0 ? v + dx : n % 3 === 1 ? v + dy : v)) };
  if (i.t === "shape") return { ...i, x1: i.x1 + dx, y1: i.y1 + dy, x2: i.x2 + dx, y2: i.y2 + dy };
  return { ...i, x: i.x + dx, y: i.y + dy };
}

/** Larger or smaller, from its top left corner. */
export function scaled(i: Item, k: number): Item {
  const b = boxOf(i);
  const x = (v: number) => b.x + (v - b.x) * k;
  const y = (v: number) => b.y + (v - b.y) * k;
  if (i.t === "stroke") return { ...i, size: i.size * k, pts: i.pts.map((v, n) => (n % 3 === 0 ? x(v) : n % 3 === 1 ? y(v) : v)) };
  if (i.t === "shape") return { ...i, x1: x(i.x1), y1: y(i.y1), x2: x(i.x2), y2: y(i.y2) };
  if (i.t === "text") return { ...i, size: i.size * k };
  return { ...i, w: i.w * k, h: i.h * k };
}

/**
 * Drawn by hand, then held still: did you mean a line, a box or a circle?
 * `null`: it stays as it is.
 */
export function straighten(pts: Points): Pick<Shape, "kind" | "x1" | "y1" | "x2" | "y2"> | null {
  const n = pts.length / 3;
  if (n < 5) return null;
  const at = (i: number): [number, number] => [pts[i * 3], pts[i * 3 + 1]];
  const [ax, ay] = at(0);
  const [bx, by] = at(n - 1);
  let length = 0;
  let off = 0;
  for (let i = 1; i < n; i++) {
    const [x, y] = at(i);
    length += Math.hypot(x - pts[i * 3 - 3], y - pts[i * 3 - 2]);
    off = Math.max(off, toLine(x, y, ax, ay, bx, by));
  }
  if (length < 60) return null;
  const apart = Math.hypot(bx - ax, by - ay);
  if (apart > length * 0.85 && off < apart * 0.09) {
    // Nearly level or upright: make it so.
    const flat = Math.abs(by - ay) < Math.abs(bx - ax) * 0.06;
    const up = Math.abs(bx - ax) < Math.abs(by - ay) * 0.06;
    return { kind: "line", x1: ax, y1: ay, x2: up ? ax : bx, y2: flat ? ay : by };
  }
  if (apart > length * 0.2) return null;
  const b = boxOf({ t: "stroke", id: 0, tool: "pen", color: "", size: 0, pts });
  if (Math.min(b.w, b.h) < 30) return null;
  const [cx, cy] = [b.x + b.w / 2, b.y + b.h / 2];
  let round = 0;
  let square = 0;
  let three = 0;
  const tri = outline({ kind: "triangle", x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h });
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i);
    const u = (x - cx) / (b.w / 2);
    const v = (y - cy) / (b.h / 2);
    round += Math.abs(Math.hypot(u, v) - 1);
    square += Math.abs(Math.max(Math.abs(u), Math.abs(v)) - 1);
    three += Math.min(...[1, 2, 3].map((k) => toLine(x, y, tri[k - 1][0], tri[k - 1][1], tri[k][0], tri[k][1]))) / (Math.min(b.w, b.h) / 2);
  }
  const [kind, miss] = ([["ellipse", round], ["rect", square], ["triangle", three]] as const).reduce((a, c) => (c[1] < a[1] ? c : a));
  if (miss / n > 0.16) return null;
  // Nearly as wide as high: a circle, a square.
  const even = kind !== "triangle" && Math.abs(b.w - b.h) < Math.max(b.w, b.h) * 0.12;
  const s = (b.w + b.h) / 2;
  return even ? { kind, x1: cx - s / 2, y1: cy - s / 2, x2: cx + s / 2, y2: cy + s / 2 } : { kind, x1: b.x, y1: b.y, x2: b.x + b.w, y2: b.y + b.h };
}

export function newBoard(kind: BoardKind, number: number, paper: Paper = "plain"): Board {
  return { id: `b${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, name: `Board ${number}`, kind, paper, items: [], updatedAt: Date.now() };
}

/** A board read from the disk; nothing in it is taken for granted. */
export function readBoard(text: string): Board | null {
  try {
    const b = JSON.parse(text) as Board;
    if (typeof b.id !== "string" || !Array.isArray(b.items)) return null;
    return {
      id: b.id,
      name: String(b.name ?? "Board").slice(0, 80),
      kind: (["white", "green", "black"] as const).find((k) => k === b.kind) ?? "white",
      paper: (["plain", "grid", "lines", "dots"] as const).find((p) => p === b.paper) ?? "plain",
      items: b.items.filter((i) => i && ["stroke", "shape", "text", "image"].includes(i.t)),
      updatedAt: Number(b.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}
