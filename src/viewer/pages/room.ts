// A PDF or a comic that's open: its pages (in your order), what you drew on
// them, and how you like to read it.

import { createStore, useStore, type StoreApi } from "zustand";
import type { FileInfo } from "@/bindings/FileInfo";
import { dirty, docOf, mark, marked, type Doc, type Room } from "../store";
import { isSpread, mixed, type Mode, type Size, type Spot } from "./layout";
import { PdfSource, PictureSource, type Source } from "./source";

/** One page as it's shown. */
export interface Leaf {
  key: number;
  /** Which file it's from (0: this one) and where in it. */
  from: number;
  page: number;
  rot: number;
}

/** Drawn on a page, in the page's own points, before it's turned. */
export type Note =
  | { t: "mark"; id: number; color: string; rects: [number, number, number, number][] }
  | { t: "ink"; id: number; color: string; size: number; wide: boolean; pts: number[] }
  /** `up`: how far the page was turned when it was written, so it reads upright then. */
  | { t: "text"; id: number; color: string; size: number; x: number; y: number; up: number; text: string };

export type PageTool = "read" | "mark" | "pen" | "note" | "rub" | "cut";
export type Tint = "none" | "warm" | "dark";

export interface Pages {
  leaves: Leaf[];
  sizes: Record<string, Size>;
  notes: Record<number, Note[]>;
  mode: Mode;
  zoom: number;
  rtl: boolean;
  tint: Tint;
  tool: PageTool;
  color: string;
  size: number;
  /** Pixels a second; 0: you scroll. */
  auto: number;
  side: boolean;
  picked: number[];
  spot: Spot;
  find: { text: string; hits: { leaf: number; n: number }[]; at: number; busy: boolean } | null;
  next: FileInfo | null;
}

interface Marked {
  page: number;
  part: number;
  mode: Mode;
  zoom: number;
  rtl: boolean;
  tint: Tint;
}

export class PagesRoom implements Room {
  store: StoreApi<Pages>;
  sources: Source[];
  save?: () => Promise<Uint8Array>;
  saveExt?: string;
  again = true;
  exports: Room["exports"];
  private back: Pick<Pages, "leaves" | "notes">[] = [];
  private on: Pick<Pages, "leaves" | "notes">[] = [];
  private later = 0;
  private gone = false;
  covered = false;
  key: number;
  private ids = 1;

  constructor(doc: Doc, main: Source) {
    this.key = doc.key;
    this.sources = [main];
    const m = marked<Marked>(doc.info);
    const leaves = Array.from({ length: main.count }, (_, page) => ({ key: this.ids++, from: 0, page, rot: 0 }));
    this.store = createStore<Pages>(() => ({
      leaves,
      sizes: { "0:0": main.first },
      notes: {},
      mode: m.mode ?? (main instanceof PdfSource ? "pages" : "comic"),
      zoom: m.zoom ?? 1,
      rtl: m.rtl ?? false,
      tint: m.tint ?? "none",
      tool: "read",
      color: "#ffd84a",
      size: 3,
      auto: 0,
      side: false,
      picked: [],
      spot: { page: Math.min(m.page ?? 0, leaves.length - 1), part: m.part ?? 0 },
      find: null,
      next: null,
    }));
    if (main instanceof PdfSource) this.save = async () => (await import("./save")).savePdf(this);
    else this.exports = [{ label: "Save as PDF…", run: async () => (await import("./save")).exportPdf(this, docOf(this.key)!.info) }];
    this.measure(!m.mode);
  }

  static async open(doc: Doc, password: (again: boolean) => Promise<string | null>): Promise<PagesRoom> {
    return new PagesRoom(doc, doc.kind === "pdf" ? await PdfSource.open(doc.info, password) : await PictureSource.open(doc.info));
  }

  get = () => this.store.getState();
  set = (p: Partial<Pages>) => {
    const { tool, color } = this.get();
    // The marker and the pens each have a colour of their own.
    if (p.color) this.colors[tool === "mark" ? "mark" : "pen"] = p.color;
    if (p.tool && p.tool !== tool) p = { ...p, color: p.tool === "mark" ? this.colors.mark : ["pen", "note"].includes(p.tool) ? this.colors.pen : color };
    this.store.setState(p);
  };
  private colors = { mark: "#ffd84a", pen: "#1d5fe0" };

  sizeOf(l: Leaf, sizes = this.get().sizes): Size {
    const s = sizes[`${l.from}:${l.page}`] ?? this.sources[l.from].first;
    return l.rot % 180 ? { w: s.h, h: s.w } : s;
  }

  /** Learn how large each page is, nearest to you first. */
  private async measure(choose: boolean, from = 0) {
    const src = this.sources[from];
    const start = from ? 0 : this.get().spot.page;
    const order = Array.from({ length: src.count }, (_, i) => i).sort((a, b) => Math.abs(a - start) - Math.abs(b - start));
    let batch: Record<string, Size> = {};
    let chosen = !choose;
    const put = () => {
      const { sizes } = this.get();
      const news = Object.entries(batch).filter(([k, s]) => {
        const old = sizes[k] ?? src.first;
        return old.w !== s.w || old.h !== s.h || !sizes[k];
      });
      batch = {};
      if (!news.length) return;
      const all = { ...sizes, ...Object.fromEntries(news) };
      // Pages of different sizes, or tall ones: a comic. Read it as one.
      const list = Object.values(all);
      const comic = !chosen && src instanceof PdfSource && ((list.length > 2 && mixed(list) && !list.every(isSpread)) || list.some((s) => s.h > s.w * 2.4));
      if (comic) chosen = true;
      this.set({ sizes: all, ...(comic ? { mode: "comic" as Mode } : {}) });
    };
    let last = performance.now();
    for (const page of order) {
      if (this.gone) return;
      try {
        batch[`${from}:${page}`] = await src.size(page);
      } catch {
        /* a broken page keeps the usual size */
      }
      if (performance.now() - last > 120) {
        put();
        last = performance.now();
        await new Promise((r) => setTimeout(r));
      }
    }
    put();
  }

  // ───────────── changes ─────────────

  edit(patch: Partial<Pick<Pages, "leaves" | "notes">>) {
    const { leaves, notes } = this.get();
    this.back.push({ leaves, notes });
    if (this.back.length > 100) this.back.shift();
    this.on = [];
    this.set(patch);
    dirty(this.key);
  }
  undo(redo = false) {
    const [a, b] = redo ? [this.on, this.back] : [this.back, this.on];
    const s = a.pop();
    if (!s) return;
    const { leaves, notes } = this.get();
    b.push({ leaves, notes });
    this.set({ ...s, picked: [] });
    dirty(this.key, this.back.length > 0);
  }
  get canUndo() {
    return this.back.length > 0;
  }
  get canRedo() {
    return this.on.length > 0;
  }
  note(leaf: number, n: Note) {
    const { notes } = this.get();
    this.edit({ notes: { ...notes, [leaf]: [...(notes[leaf] ?? []).filter((x) => x.id !== n.id), n] } });
  }
  unnote(leaf: number, id: number) {
    const { notes } = this.get();
    this.edit({ notes: { ...notes, [leaf]: (notes[leaf] ?? []).filter((x) => x.id !== id) } });
  }
  id = () => this.ids++;

  /** The pages ticked at the side, or the one you're on. */
  chosen(): Leaf[] {
    const { leaves, picked, spot } = this.get();
    return picked.length ? leaves.filter((l) => picked.includes(l.key)) : [leaves[spot.page]].filter(Boolean);
  }
  turn(by: number) {
    const them = new Set(this.chosen().map((l) => l.key));
    this.edit({ leaves: this.get().leaves.map((l) => (them.has(l.key) ? { ...l, rot: (l.rot + by + 360) % 360 } : l)) });
  }
  drop() {
    const them = new Set(this.chosen().map((l) => l.key));
    const leaves = this.get().leaves.filter((l) => !them.has(l.key));
    if (!leaves.length) return;
    this.edit({ leaves });
    this.set({ picked: [], spot: { page: Math.min(this.get().spot.page, leaves.length - 1), part: 0 } });
  }
  move(keys: number[], before: number | null) {
    const { leaves } = this.get();
    const them = leaves.filter((l) => keys.includes(l.key));
    const rest = leaves.filter((l) => !keys.includes(l.key));
    const at = before === null ? rest.length : rest.findIndex((l) => l.key === before);
    if (at < 0) return;
    this.edit({ leaves: [...rest.slice(0, at), ...them, ...rest.slice(at)] });
  }
  /** Pages of another file, after the page you're on. */
  async add(info: FileInfo, password: (again: boolean) => Promise<string | null>) {
    const src = info.ext === "pdf" ? await PdfSource.open(info, password) : await PictureSource.open(info);
    const from = this.sources.push(src) - 1;
    const { leaves, picked, spot, sizes } = this.get();
    const at = picked.length ? leaves.findIndex((l) => l.key === picked[picked.length - 1]) : spot.page;
    this.set({ sizes: { ...sizes, [`${from}:0`]: src.first } });
    this.edit({ leaves: [...leaves.slice(0, at + 1), ...Array.from({ length: src.count }, (_, page) => ({ key: this.ids++, from, page, rot: 0 })), ...leaves.slice(at + 1)] });
    this.measure(false, from);
  }

  // ───────────── reading ─────────────

  at(spot: Spot) {
    this.set({ spot });
    this.keep();
  }
  keep() {
    window.clearTimeout(this.later);
    this.later = window.setTimeout(() => this.remember(), 900);
  }
  remember(cover?: string) {
    window.clearTimeout(this.later);
    const s = this.get();
    const m: Marked = { page: s.spot.page, part: Math.round(s.spot.part * 1000) / 1000, mode: s.mode, zoom: s.zoom, rtl: s.rtl, tint: s.tint };
    mark(this.key, m, (s.spot.page + s.spot.part) / Math.max(1, s.leaves.length - 0.5), cover);
  }

  private hunt = 0;
  async find(text: string) {
    const mine = ++this.hunt;
    const q = text.trim().toLowerCase();
    if (!q) return this.set({ find: { text, hits: [], at: 0, busy: false } });
    this.set({ find: { text, hits: [], at: -1, busy: true } });
    const { leaves, spot } = this.get();
    const hits: { leaf: number; n: number }[] = [];
    for (let i = 0; i < leaves.length; i++) {
      const l = leaves[i];
      const t = (await this.sources[l.from].text?.(l.page).catch(() => ""))?.toLowerCase() ?? "";
      if (mine !== this.hunt) return;
      for (let n = 0, p = t.indexOf(q); p >= 0; p = t.indexOf(q, p + q.length)) hits.push({ leaf: i, n: n++ });
      if (i % 20 === 19) this.set({ find: { text, hits: [...hits], at: this.get().find?.at ?? -1, busy: true } });
    }
    this.set({ find: { text, hits, at: hits.length ? Math.max(0, hits.findIndex((h) => h.leaf >= spot.page)) : -1, busy: false } });
  }
  step(by: number) {
    const f = this.get().find;
    if (f?.hits.length) this.set({ find: { ...f, at: (f.at + by + f.hits.length) % f.hits.length } });
  }

  close() {
    this.gone = true;
    this.remember();
    for (const s of this.sources) s.close();
  }
}

export const usePages = <T>(room: PagesRoom, pick: (s: Pages) => T): T => useStore(room.store, pick);

/** A point beside the words' corner, as the words lie, on the page as it was before any turn. */
export function beside(n: { x: number; y: number; up: number }, dx: number, dy: number): [number, number] {
  const a = (-n.up * Math.PI) / 180;
  return [n.x + dx * Math.cos(a) - dy * Math.sin(a), n.y + dx * Math.sin(a) + dy * Math.cos(a)];
}
