// Where every page goes. Each is scaled on its own, so a chapter whose pages
// differ in size still reads as one even column, and a double page gets room.

export type Mode = "comic" | "pages" | "whole" | "book" | "real";

export interface Size {
  w: number;
  h: number;
}
export interface Place extends Size {
  top: number;
  left: number;
  /** Points on the page → pixels here. */
  k: number;
  /** Shaped differently from the page before. */
  odd: boolean;
}
export interface Laid {
  places: Place[];
  height: number;
  width: number;
}

/** Wide enough to be two pages side by side. */
export const isSpread = (s: Size) => s.w > s.h * 1.12;

const differs = (a: Size, b: Size) => Math.abs(a.w / a.h - b.w / b.h) > 0.04 * (b.w / b.h) || Math.abs(a.w - b.w) > 0.03 * b.w;

/** Do these pages have different sizes? (Then they're read as a comic.) */
export const mixed = (sizes: Size[]) => sizes.some((s) => differs(s, sizes[0]));

/** How wide the reading column is at 100%. */
export const column = (W: number) => Math.min(W - 12, Math.max(560, W * 0.5));

export function layout(sizes: Size[], mode: Mode, zoom: number, W: number, H: number, rtl = false): Laid {
  const places: Place[] = [];
  const odd = (i: number) => i > 0 && differs(sizes[i], sizes[i - 1]);
  const col = column(W) * zoom;
  let width = W;
  let top = 0;
  if (mode === "whole" || mode === "book") {
    const room = { w: (W - 16) * zoom, h: (H - 16) * zoom };
    for (let i = 0; i < sizes.length; ) {
      // The cover stands alone; so does a double page.
      const pair = mode === "book" && i > 0 && i + 1 < sizes.length && !isSpread(sizes[i]) && !isSpread(sizes[i + 1]);
      const row = pair ? [i, i + 1] : [i];
      // Side by side they're equally high.
      const wide = row.reduce((a, n) => a + sizes[n].w / sizes[n].h, 0);
      const h = Math.min(room.h, room.w / wide);
      const total = wide * h;
      width = Math.max(width, total + 16);
      let left = -total / 2;
      const slot = Math.max(H, h + 16);
      const at: Place[] = [];
      for (const n of rtl ? [...row].reverse() : row) {
        const w = (sizes[n].w / sizes[n].h) * h;
        at.push({ top: top + (slot - h) / 2, left, w, h, k: h / sizes[n].h, odd: odd(n) });
        left += w;
      }
      places.push(...(rtl ? at.reverse() : at));
      top += slot;
      i += row.length;
    }
  } else {
    const gap = mode === "comic" ? 0 : 14;
    if (gap) top = gap;
    for (let i = 0; i < sizes.length; i++) {
      const s = sizes[i];
      let w = mode === "real" ? s.w * (96 / 72) * zoom : col;
      // A double page: as large as its halves would be, if there's room.
      if (mode !== "real" && isSpread(s)) w = Math.min(col * 2, Math.max(col, (W - 12) * Math.max(1, zoom)));
      const h = (w * s.h) / s.w;
      width = Math.max(width, w + 12);
      places.push({ top, left: -w / 2, w, h, k: w / s.w, odd: odd(i) });
      top += h + gap;
    }
  }
  for (const p of places) p.left += width / 2;
  return { places, height: top, width };
}

/** The page at this height. */
export function pageAt(places: Place[], y: number): number {
  let [a, b] = [0, places.length - 1];
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (places[m].top <= y) a = m;
    else b = m - 1;
  }
  return Math.max(0, a);
}

/** A place in the book that stays the same when sizes change: page + how far down it. */
export interface Spot {
  page: number;
  part: number;
}
export function spotAt(places: Place[], y: number): Spot {
  const page = pageAt(places, y);
  const p = places[page];
  return { page, part: p ? Math.max(0, Math.min(1, (y - p.top) / p.h)) : 0 };
}
export const yOf = (places: Place[], s: Spot) => {
  const p = places[Math.min(s.page, places.length - 1)];
  return p ? p.top + p.h * s.part : 0;
};
