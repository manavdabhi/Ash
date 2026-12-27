// Draws a board: its surface, and marker or chalk on it. Chalk is a real
// texture: the grain belongs to the board, so a stroke only fills its high
// points, and a duster never gets quite everything off.

import { getStroke } from "perfect-freehand";
import { BH, BW, colorOf, outline, type Board, type BoardKind, type Item, type Paper, type Shape, type Stroke } from "./model";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const T = 256;

/** The same "random" numbers each time. */
function dice(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Noise that meets itself at the edges of the tile, 0–1. */
function noise(cells: number, seed: number): Float32Array {
  const r = dice(seed);
  const grid = Float32Array.from({ length: cells * cells }, r);
  const out = new Float32Array(T * T);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < T; y++)
    for (let x = 0; x < T; x++) {
      const [gx, gy] = [(x / T) * cells, (y / T) * cells];
      const [x0, y0] = [Math.floor(gx), Math.floor(gy)];
      const [u, v] = [smooth(gx - x0), smooth(gy - y0)];
      const g = (a: number, b: number) => grid[(b % cells) * cells + (a % cells)];
      out[y * T + x] = (g(x0, y0) * (1 - u) + g(x0 + 1, y0) * u) * (1 - v) + (g(x0, y0 + 1) * (1 - u) + g(x0 + 1, y0 + 1) * u) * v;
    }
  return out;
}

let layers: { fine: Float32Array; mid: Float32Array; big: Float32Array } | null = null;
const grain = () => (layers ??= { fine: noise(128, 7), mid: noise(46, 21), big: noise(5, 99) });

const tiles = new Map<string, HTMLCanvasElement>();

/** A tile of one colour whose cover follows `alpha` (of the noise there). */
function tile(key: string, color: string, alpha: (fine: number, mid: number, big: number) => number): HTMLCanvasElement {
  const known = tiles.get(key);
  if (known) return known;
  const c = document.createElement("canvas");
  c.width = c.height = T;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.fillRect(0, 0, 1, 1);
  const [r, gr, b] = g.getImageData(0, 0, 1, 1).data;
  const img = g.createImageData(T, T);
  const n = grain();
  for (let i = 0; i < T * T; i++) img.data.set([r, gr, b, Math.max(0, Math.min(1, alpha(n.fine[i], n.mid[i], n.big[i]))) * 255], i * 4);
  g.putImageData(img, 0, 0);
  if (tiles.size > 60) tiles.clear();
  tiles.set(key, c);
  return c;
}

const paint = (c: Ctx, key: string, color: string, alpha: Parameters<typeof tile>[2]) => c.createPattern(tile(key, color, alpha), "repeat")!;

/** What a pen leaves on this board. */
function ink(c: Ctx, tool: Stroke["tool"], color: string, kind: BoardKind): string | CanvasPattern {
  if (kind === "white") return color;
  // Chalk: hard where the board stands out, gone where it dips.
  if (tool === "wide") return paint(c, `w${color}`, color, (f, m) => (f * 0.5 + m * 0.5 - 0.4) * 2.1);
  if (tool === "fine") return paint(c, `f${color}`, color, (f, m) => 0.25 + (f * 0.65 + m * 0.35 - 0.28) * 2.6);
  return paint(c, `p${color}`, color, (f, m) => 0.1 + (f * 0.6 + m * 0.4 - 0.29) * 2.7);
}

function pathOf(points: number[][]): Path2D {
  const p = new Path2D();
  if (points.length < 3) return p;
  p.moveTo(points[0][0], points[0][1]);
  for (let i = 0; i < points.length; i++) {
    const [a, b] = [points[i], points[(i + 1) % points.length]];
    p.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  p.closePath();
  return p;
}

const hand = { pen: 0.32, fine: 0.5, wide: 0.05, eraser: 0, duster: 0 };

function strokePath(s: Pick<Stroke, "tool" | "size" | "pts">, last = true): Path2D {
  const pts: number[][] = [];
  for (let n = 0; n < s.pts.length; n += 3) pts.push([s.pts[n], s.pts[n + 1], s.pts[n + 2]]);
  const thin = hand[s.tool];
  // A mouse has no pressure: the speed stands in for it.
  const real = pts.some((p) => p[2] !== 0.5);
  return pathOf(getStroke(pts, { size: s.size, thinning: thin, smoothing: 0.55, streamline: s.tool === "duster" ? 0.2 : 0.42, simulatePressure: !real && thin > 0, last }));
}

/** Crumbs beside a chalk line. */
function crumbs(c: Ctx, s: Pick<Stroke, "size" | "pts" | "id">, color: string) {
  const r = dice(s.id * 7919 + 13);
  c.fillStyle = color;
  let since = 0;
  for (let n = 3; n < s.pts.length; n += 3) {
    since += Math.hypot(s.pts[n] - s.pts[n - 3], s.pts[n + 1] - s.pts[n - 2]);
    while (since > 26) {
      since -= 26;
      if (r() > 0.55) continue;
      const a = r() * Math.PI * 2;
      const d = s.size * (0.45 + r() * 0.4);
      c.globalAlpha = 0.15 + r() * 0.3;
      const z = 0.7 + r() * 1.5;
      c.fillRect(s.pts[n] + Math.cos(a) * d, s.pts[n + 1] + Math.sin(a) * d, z, z);
    }
  }
}

export function drawStroke(c: Ctx, s: Stroke, kind: BoardKind, last = true) {
  c.save();
  const path = strokePath(s, last);
  if (s.tool === "eraser" || s.tool === "duster") {
    c.globalCompositeOperation = "destination-out";
    // The duster wipes; a trace of chalk stays behind.
    c.fillStyle = s.tool === "duster" && kind !== "white" ? paint(c, "wipe", "#000", (f, m, b) => 0.84 + f * 0.1 + m * 0.08 + b * 0.05) : "#000";
    c.fill(path);
    if (s.tool === "duster" && kind !== "white") {
      c.globalCompositeOperation = "source-over";
      c.fillStyle = paint(c, "haze", "#fff", (f, m, b) => 0.012 + b * 0.05 + m * f * 0.03);
      c.fill(path);
    }
  } else {
    const color = colorOf(s.color, kind);
    if (kind === "white") {
      c.globalAlpha = s.tool === "wide" ? 0.38 : 0.95;
      if (s.tool === "wide") c.globalCompositeOperation = "multiply";
    }
    c.fillStyle = ink(c, s.tool, color, kind);
    c.fill(path);
    if (kind !== "white" && s.tool === "pen") crumbs(c, s, color);
  }
  c.restore();
}

function drawShape(c: Ctx, s: Shape, kind: BoardKind) {
  const color = colorOf(s.color, kind);
  const line = outline(s);
  c.save();
  c.lineWidth = s.size;
  c.lineCap = c.lineJoin = "round";
  c.fillStyle = c.strokeStyle = ink(c, s.tool, color, kind);
  c.beginPath();
  line.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y)));
  if (line.length > 2) c.closePath();
  if (s.fill && line.length > 2) {
    c.globalAlpha = kind === "white" ? 0.2 : 0.4;
    c.fill();
    c.globalAlpha = 1;
  }
  c.stroke();
  if (s.kind === "arrow") {
    const a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
    const l = Math.min(Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * 0.5, 14 + s.size * 2.6);
    c.beginPath();
    for (const d of [-0.5, 0.5]) {
      c.moveTo(s.x2, s.y2);
      c.lineTo(s.x2 - Math.cos(a + d) * l, s.y2 - Math.sin(a + d) * l);
    }
    c.stroke();
  }
  c.restore();
}

export const HAND = '"Kalam", "Segoe Print", cursive';

/** Pictures on boards, once read. */
const pictures = new Map<string, HTMLImageElement>();

export async function loadPictures(items: Item[]) {
  await Promise.all(
    items.map(async (i) => {
      if (i.t !== "image" || pictures.has(i.src)) return;
      const img = new Image();
      img.src = i.src;
      await img.decode().catch(() => {});
      pictures.set(i.src, img);
    }),
  );
  if (items.some((i) => i.t === "text")) await document.fonts.load(`40px ${HAND}`).catch(() => {});
}

export function drawItem(c: Ctx, i: Item, kind: BoardKind) {
  if (i.t === "stroke") drawStroke(c, i, kind);
  else if (i.t === "shape") drawShape(c, i, kind);
  else if (i.t === "text") {
    c.save();
    c.font = `${i.size}px ${HAND}`;
    c.textBaseline = "top";
    c.fillStyle = ink(c, "fine", colorOf(i.color, kind), kind);
    i.text.split("\n").forEach((l, n) => c.fillText(l, i.x, i.y + n * i.size * 1.3 + i.size * 0.12));
    c.restore();
  } else {
    const img = pictures.get(i.src);
    if (img?.naturalWidth) c.drawImage(img, i.x, i.y, i.w, i.h);
  }
}

const SURFACE: Record<BoardKind, [string, string]> = {
  white: ["#fdfdfb", "#f1f2f4"],
  green: ["#2c6650", "#1f4c3b"],
  black: ["#2b2c30", "#1b1c1f"],
};

/** The empty board, `c` already in the board's measure. */
export function drawSurface(c: Ctx, kind: BoardKind, paper: Paper) {
  const [a, b] = SURFACE[kind];
  const g = c.createRadialGradient(BW * 0.42, BH * 0.3, 80, BW / 2, BH / 2, BW * 0.72);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  c.fillStyle = g;
  c.fillRect(0, 0, BW, BH);
  if (kind !== "white") {
    // Years of chalk, wiped off.
    c.save();
    c.scale(5, 3.2);
    c.fillStyle = paint(c, "years", "#fff", (_f, m, d) => (d - 0.35) * 0.09 + m * 0.014);
    c.fillRect(0, 0, BW, BH);
    c.restore();
    c.fillStyle = paint(c, "grit", "#fff", (f) => (f - 0.55) * 0.09);
    c.fillRect(0, 0, BW, BH);
  }
  if (paper === "plain") return;
  c.save();
  c.strokeStyle = c.fillStyle = kind === "white" ? "rgba(60, 80, 130, 0.17)" : "rgba(255, 255, 255, 0.15)";
  c.lineWidth = 1.5;
  const step = paper === "lines" ? 72 : 60;
  c.beginPath();
  if (paper === "dots") {
    for (let y = step; y < BH; y += step) for (let x = step; x < BW; x += step) c.fillRect(x - 2, y - 2, 4, 4);
  } else {
    for (let y = step; y < BH; y += step) {
      c.moveTo(0, y);
      c.lineTo(BW, y);
    }
    if (paper === "grid")
      for (let x = step; x < BW; x += step) {
        c.moveTo(x, 0);
        c.lineTo(x, BH);
      }
    c.stroke();
  }
  c.restore();
}

/** The whole board as a picture, `width` pixels wide. */
export async function render(b: Board, width: number): Promise<HTMLCanvasElement> {
  await loadPictures(b.items);
  const make = () => {
    const c = document.createElement("canvas");
    c.width = width;
    c.height = Math.round((width * BH) / BW);
    const g = c.getContext("2d")!;
    g.scale(width / BW, width / BW);
    return [c, g] as const;
  };
  const [out, g] = make();
  drawSurface(g, b.kind, b.paper);
  // On its own layer: the eraser takes off the ink, not the board.
  const [ink, i] = make();
  for (const item of b.items) drawItem(i, item, b.kind);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(ink, 0, 0);
  return out;
}
