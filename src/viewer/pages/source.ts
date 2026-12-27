// Where pages come from: a PDF, or pictures in an archive.

import * as pdfjs from "pdfjs-dist";
import Worker from "pdfjs-dist/build/pdf.worker.min.mjs?worker";
import type { FileInfo } from "@/bindings/FileInfo";
import { api } from "@/lib/backend";
import { bytesOf } from "../store";
import { openZip, picturesIn, typeOf, type Pack } from "../zip";
import type { Size } from "./layout";

export interface Links {
  go(page: number, y?: number): void;
  out(url: string): void;
  changed(): void;
}

export interface Source {
  count: number;
  first: Size;
  size(page: number): Promise<Size>;
  /** `rot`: turned by you, on top of how the file has it. */
  draw(page: number, scale: number, rot: number, off?: AbortSignal): Promise<HTMLCanvasElement>;
  /** Letters you can select, links and form fields, over the picture. */
  dress?(page: number, scale: number, rot: number, letters: HTMLElement, fields: HTMLElement, links: Links): Promise<void>;
  text?(page: number): Promise<string>;
  close(): void;
}

// ───────────── PDF ─────────────

let worker: pdfjs.PDFWorker | null = null;
const HOME = new URL("/pdfjs/", window.location.href).href;

export class PdfSource implements Source {
  first: Size = { w: 595, h: 842 };
  private words = new Map<number, Promise<string>>();
  private constructor(
    readonly pdf: pdfjs.PDFDocumentProxy,
    private task: pdfjs.PDFDocumentLoadingTask,
    readonly password: string | undefined,
  ) {}

  static async open(info: FileInfo | Uint8Array, password: (again: boolean) => Promise<string | null>): Promise<PdfSource> {
    if (!worker) worker = new pdfjs.PDFWorker({ port: new Worker() } as never);
    const how: Record<string, unknown> = { worker, cMapUrl: `${HOME}cmaps/`, cMapPacked: true, standardFontDataUrl: `${HOME}standard_fonts/`, wasmUrl: `${HOME}wasm/`, iccUrl: `${HOME}iccs/`, verbosity: 0 };
    if (info instanceof Uint8Array) how.data = info;
    else if (info.size < 24e6) how.data = await bytesOf(info);
    else {
      // Only the parts it needs.
      const t = new pdfjs.PDFDataRangeTransport(info.size, null);
      t.requestDataRange = (a: number, b: number) => void bytesOf(info, a, b - a).then((d) => t.onDataRange(a, d));
      Object.assign(how, { range: t, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1 << 19 });
    }
    const task = pdfjs.getDocument(how as never);
    let used: string | undefined;
    task.onPassword = (answer: (p: string | Error) => void, why: number) => {
      password(why === pdfjs.PasswordResponses.INCORRECT_PASSWORD).then((p) => answer(p === null ? new Error("It needs its password.") : (used = p)));
    };
    const s = new PdfSource(await task.promise, task, used);
    s.first = await s.size(0);
    return s;
  }

  get count() {
    return this.pdf.numPages;
  }
  async size(page: number) {
    const p = await this.pdf.getPage(page + 1);
    const v = p.getViewport({ scale: 1 });
    return { w: v.width, h: v.height };
  }
  async view(page: number, scale: number, rot: number) {
    const p = await this.pdf.getPage(page + 1);
    return { p, v: p.getViewport({ scale, rotation: (p.rotate + rot) % 360 }) };
  }
  async draw(page: number, scale: number, rot: number, off?: AbortSignal) {
    const { p, v } = await this.view(page, scale, rot);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(v.width));
    canvas.height = Math.max(1, Math.round(v.height));
    off?.throwIfAborted();
    // Form fields are real ones, above it.
    const job = p.render({ canvas, viewport: v, annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS });
    off?.addEventListener("abort", () => job.cancel());
    await job.promise;
    return canvas;
  }
  async dress(page: number, scale: number, rot: number, letters: HTMLElement, fields: HTMLElement, links: Links) {
    const { p, v } = await this.view(page, scale, rot);
    for (const el of [letters, fields]) {
      el.replaceChildren();
      el.style.setProperty("--scale-factor", String(scale));
      el.style.setProperty("--user-unit", "1");
      el.style.setProperty("--total-scale-factor", String(scale));
      el.style.setProperty("--scale-round-x", "1px");
      el.style.setProperty("--scale-round-y", "1px");
    }
    await new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: letters, viewport: v } as never).render();
    const annotations = await p.getAnnotations({ intent: "display" });
    if (!annotations.length) return;
    const pdf = this.pdf;
    const goto = async (dest: unknown) => {
      const d = (typeof dest === "string" ? await pdf.getDestination(dest) : dest) as [unknown, { name: string }, number, number] | null;
      if (!Array.isArray(d)) return;
      const n = typeof d[0] === "number" ? d[0] : await pdf.getPageIndex(d[0] as never);
      const to = (await pdf.getPage(n + 1)).getViewport({ scale: 1 });
      links.go(n, d[1]?.name === "XYZ" && d[3] ? to.convertToViewportPoint(0, d[3])[1] : 0);
    };
    const service = {
      externalLinkEnabled: true,
      getDestinationHash: () => "#",
      getAnchorUrl: () => "#",
      addLinkAttributes: (a: HTMLAnchorElement, url: string) => {
        a.href = url;
        a.title = url;
        a.onclick = () => (links.out(url), false);
      },
      goToDestination: goto,
      goToPage: (n: number) => links.go(n - 1),
      executeNamedAction: () => {},
      executeSetOCGState: () => {},
      eventBus: { dispatch: () => {}, on: () => {} },
    };
    const layer = new pdfjs.AnnotationLayer({ div: fields as HTMLDivElement, page: p, viewport: v.clone({ dontFlip: true }), accessibilityManager: null, annotationCanvasMap: null, annotationEditorUIManager: null, structTreeLayer: null, commentManager: null, linkService: service, annotationStorage: pdf.annotationStorage } as never);
    (pdf.annotationStorage as unknown as { onSetModified: () => void }).onSetModified = links.changed;
    await layer.render({ annotations, renderForms: true, linkService: service, annotationStorage: pdf.annotationStorage, viewport: v.clone({ dontFlip: true }), page: p, div: fields } as never);
  }
  text(page: number) {
    let t = this.words.get(page);
    if (!t) {
      t = this.pdf
        .getPage(page + 1)
        .then((p) => p.getTextContent())
        .then((c) => c.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? " " : "") : "")).join(""));
      this.words.set(page, t);
    }
    return t;
  }
  close() {
    this.task.destroy().catch(() => {});
  }
}

// ───────────── pictures ─────────────

/** Its size, from its first bytes. */
export function pictureSize(b: Uint8Array): Size | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 30) return null;
  if (v.getUint32(0) === 0x89504e47) return { w: v.getUint32(16), h: v.getUint32(20) };
  if (v.getUint32(0) === 0x47494638) return { w: v.getUint16(6, true), h: v.getUint16(8, true) };
  if (v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250) {
    const kind = v.getUint32(12);
    if (kind === 0x56503858) return { w: 1 + (v.getUint32(24, true) & 0xffffff), h: 1 + (v.getUint32(26, true) >>> 8) };
    if (kind === 0x56503820) return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (kind === 0x5650384c) {
      const n = v.getUint32(21, true);
      return { w: (n & 0x3fff) + 1, h: ((n >>> 14) & 0x3fff) + 1 };
    }
  }
  if (v.getUint16(0) === 0xffd8) {
    let turned = false;
    for (let p = 2; p + 9 < b.length; ) {
      if (b[p] !== 0xff) return null;
      const m = b[p + 1];
      if (m === 0xff) {
        p++;
        continue;
      }
      if (m === 0xe1 && v.getUint32(p + 4) === 0x45786966) turned = exifTurned(b.subarray(p + 10, p + 2 + v.getUint16(p + 2)));
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        const [h, w] = [v.getUint16(p + 5), v.getUint16(p + 7)];
        return turned ? { w: h, h: w } : { w, h };
      }
      p += 2 + v.getUint16(p + 2);
    }
  }
  return null;
}

/** Photographed on its side. */
function exifTurned(t: Uint8Array): boolean {
  const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (t.length < 14) return false;
  const le = v.getUint16(0) === 0x4949;
  const at = v.getUint32(4, le);
  if (at + 2 > t.length) return false;
  const n = v.getUint16(at, le);
  for (let i = 0; i < n && at + 14 + i * 12 <= t.length; i++) if (v.getUint16(at + 2 + i * 12, le) === 0x112) return v.getUint16(at + 10 + i * 12, le) >= 5;
  return false;
}

export class PictureSource implements Source {
  first: Size = { w: 800, h: 1200 };
  private lately = new Map<number, Promise<ImageBitmap>>();
  constructor(
    readonly pack: Pack,
    readonly names: string[],
  ) {}

  static async open(info: FileInfo): Promise<PictureSource> {
    const pack = await openPack(info);
    const names = picturesIn(pack);
    if (!names.length) throw new Error("There are no pictures in it.");
    const s = new PictureSource(pack, names);
    s.first = await s.size(0);
    return s;
  }
  get count() {
    return this.names.length;
  }
  bytes(page: number) {
    return this.pack.read(this.names[page]);
  }
  private bitmap(page: number) {
    let b = this.lately.get(page);
    if (!b) {
      b = this.bytes(page).then((d) => createImageBitmap(new Blob([d as BlobPart], { type: typeOf(this.names[page]) })));
      this.lately.set(page, b);
      for (const [n, old] of this.lately) {
        if (this.lately.size <= 6) break;
        this.lately.delete(n);
        old.then((o) => o.close()).catch(() => {});
      }
    }
    return b;
  }
  async size(page: number): Promise<Size> {
    const known = pictureSize(await this.bytes(page));
    if (known?.w && known.h) return known;
    const b = await this.bitmap(page).catch(() => null);
    return b ? { w: b.width, h: b.height } : this.first;
  }
  async draw(page: number, scale: number, rot: number, off?: AbortSignal) {
    const b = await this.bitmap(page);
    off?.throwIfAborted();
    const [w, h] = [Math.max(1, Math.round(b.width * scale)), Math.max(1, Math.round(b.height * scale))];
    const c = document.createElement("canvas");
    [c.width, c.height] = rot % 180 ? [h, w] : [w, h];
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.translate(c.width / 2, c.height / 2);
    g.rotate((rot * Math.PI) / 180);
    g.drawImage(b, -w / 2, -h / 2, w, h);
    return c;
  }
  close() {
    for (const b of this.lately.values()) b.then((o) => o.close()).catch(() => {});
    this.lately.clear();
  }
}

/** Any archive: ZIPs are read in place, the others unpacked by Windows. */
export async function openPack(info: FileInfo): Promise<Pack> {
  const head = await bytesOf(info, 0, 4);
  if (head[0] === 0x50 && head[1] === 0x4b) return openZip(info.size, (from, len) => bytesOf(info, from, len));
  const all = await api.fileUnpack(info.id);
  return { entries: all.map(([name, size]) => ({ name, size })), read: async (name) => new Uint8Array(await api.fileUnpacked(info.id, name)) };
}
