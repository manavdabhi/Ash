// Writes the pages back: in your order, turned as you turned them, with what
// you drew on them. Everything else in the file stays as it was.

import { BlendMode, degrees, PDFDocument, rgb, StandardFonts, type PDFImage, type PDFPage, PDFName } from "@cantoo/pdf-lib";
import { getStroke } from "perfect-freehand";
import type { FileInfo } from "@/bindings/FileInfo";
import { api } from "@/lib/backend";
import { bytesOf, docOf } from "../store";
import { PermissionFlag } from "pdfjs-dist";
import { beside, type Leaf, type Note, type PagesRoom } from "./room";
import { PdfSource, PictureSource } from "./source";

const color = (hex: string) => rgb(...([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));

/** The line a pen leaves, as a path. `at`: page → wherever it's drawn. */
export function inkPath(n: Extract<Note, { t: "ink" }>, at: (x: number, y: number) => [number, number] = (x, y) => [x, y]): string {
  const pts: number[][] = [];
  for (let i = 0; i < n.pts.length; i += 3) pts.push([n.pts[i], n.pts[i + 1], n.pts[i + 2]]);
  const o = getStroke(pts, { size: n.size, thinning: n.wide ? 0 : 0.35, smoothing: 0.55, streamline: 0.4, simulatePressure: !n.wide, last: true });
  if (o.length < 3) return "";
  const f = ([x, y]: number[]) => at(x, y).map((v) => v.toFixed(2)).join(" ");
  const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  return `M ${f(o[0])} ${o.map((p, i) => `Q ${f(p)} ${f(mid(p, o[(i + 1) % o.length]))}`).join(" ")} Z`;
}

/** Words as a picture, for letters the PDF's own fonts don't have. */
async function wordsPicture(n: Extract<Note, { t: "text" }>): Promise<{ png: Uint8Array; w: number; h: number }> {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  const k = 4;
  const font = `${n.size * k}px "Segoe UI", system-ui, sans-serif`;
  g.font = font;
  const lines = n.text.split("\n");
  c.width = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width))) + 4;
  c.height = Math.ceil(lines.length * n.size * 1.3 * k);
  g.font = font;
  g.fillStyle = n.color;
  g.textBaseline = "top";
  lines.forEach((l, i) => g.fillText(l, 0, (i * 1.3 + 0.12) * n.size * k));
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), "image/png"));
  return { png: new Uint8Array(await blob.arrayBuffer()), w: c.width / k, h: c.height / k };
}

async function drawNotes(out: PDFDocument, page: PDFPage, notes: Note[], at: (x: number, y: number) => [number, number]) {
  // Paths are drawn with y going down; turned over they land where they should.
  const flip = (x: number, y: number): [number, number] => {
    const [a, b] = at(x, y);
    return [a, -b];
  };
  for (const n of notes) {
    if (n.t === "mark") {
      const d = n.rects.map(([x, y, w, h]) => `M ${[flip(x, y), flip(x + w, y), flip(x + w, y + h), flip(x, y + h)].map((p) => p.map((v) => v.toFixed(2)).join(" ")).join(" L ")} Z`).join(" ");
      page.drawSvgPath(d, { x: 0, y: 0, color: color(n.color), opacity: 0.45, blendMode: BlendMode.Multiply });
    } else if (n.t === "ink") {
      const d = inkPath(n, flip);
      if (d) page.drawSvgPath(d, { x: 0, y: 0, color: color(n.color), opacity: n.wide ? 0.4 : 1, blendMode: n.wide ? BlendMode.Multiply : BlendMode.Normal });
    } else {
      const [ox, oy] = at(n.x, n.y);
      const [px, py] = at(...beside(n, 1, 0));
      const lean = (Math.atan2(py - oy, px - ox) * 180) / Math.PI;
      const font = await out.embedFont(StandardFonts.Helvetica);
      const lines = n.text.split("\n");
      // The font writes "?" for a letter it lacks, without a word about it.
      const has = new Set(font.getCharacterSet());
      const plain = [...lines.join("")].every((c) => has.has(c.codePointAt(0)!));
      if (plain) {
        for (const [i, l] of lines.entries()) {
          const [x, y] = at(...beside(n, 0, (i * 1.3 + 1.02) * n.size));
          page.drawText(l, { x, y, size: n.size, font, color: color(n.color), rotate: degrees(lean) });
        }
      } else {
        const p = await wordsPicture(n);
        const [x, y] = at(...beside(n, 0, p.h));
        page.drawImage(await out.embedPng(p.png), { x, y, width: p.w, height: p.h, rotate: degrees(lean) });
      }
    }
  }
}

async function embed(out: PDFDocument, src: PictureSource, page: number): Promise<PDFImage> {
  const b = await src.bytes(page);
  try {
    if (b[0] === 0xff && b[1] === 0xd8) return await out.embedJpg(b);
    if (b[0] === 0x89) return await out.embedPng(b);
  } catch {
    /* drawn anew below */
  }
  const c = await src.draw(page, 1, 0);
  const blob = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), "image/jpeg", 0.93));
  return out.embedJpg(await blob.arrayBuffer());
}

/** Its owner may have locked it, even if anyone can read it. */
async function mayChange(src: PdfSource) {
  const may = await src.pdf.getPermissions();
  if (may && !may.has(PermissionFlag.MODIFY_CONTENTS)) throw new Error("Whoever made this PDF locked it against changes.");
}

/** These pages on `out`: its own ones as they are, the others added. */
async function lay(room: PagesRoom, out: PDFDocument, leaves: Leaf[], own: PDFPage[] | null): Promise<PDFPage[]> {
  const all: PDFPage[] = [];
  const { notes } = room.get();
  const others = new Map<number, PDFDocument>();
  for (const l of leaves) {
    const src = room.sources[l.from];
    let page: PDFPage;
    let at: (x: number, y: number) => [number, number];
    if (src instanceof PdfSource) {
      if (own && l.from === 0) page = own[l.page];
      else {
        let from = others.get(l.from);
        if (!from) {
          await mayChange(src);
          from = await PDFDocument.load(await src.pdf.getData(), { password: src.password ?? "" });
          others.set(l.from, from);
        }
        page = out.addPage((await out.copyPages(from, [l.page]))[0]);
      }
      const { v } = await src.view(l.page, 1, 0);
      at = (x, y) => v.convertToPdfPoint(x, y) as [number, number];
      if (l.rot) page.setRotation(degrees((page.getRotation().angle + l.rot) % 360));
    } else {
      const s = await src.size(l.page);
      page = out.addPage([s.w * 0.75, s.h * 0.75]);
      page.drawImage(await embed(out, src as PictureSource, l.page), { x: 0, y: 0, width: s.w * 0.75, height: s.h * 0.75 });
      at = (x, y) => [x * 0.75, (s.h - y) * 0.75];
      if (l.rot) page.setRotation(degrees(l.rot));
    }
    await drawNotes(out, page, notes[l.key] ?? [], at);
    all.push(page);
  }
  return all;
}

/** Exactly these pages, in this order: the tree they hang in is made anew. */
function order(out: PDFDocument, pages: PDFPage[]) {
  const root = out.catalog.Pages();
  const at = out.catalog.get(PDFName.of("Pages"))!;
  for (const p of pages) {
    // What a page has from the branch it hung on, it gets itself.
    for (const k of ["Resources", "MediaBox", "CropBox", "Rotate"]) {
      const name = PDFName.of(k);
      const v = p.node.getInheritableAttribute(name);
      if (v && !p.node.has(name)) p.node.set(name, v);
    }
  }
  for (const p of pages) p.node.set(PDFName.of("Parent"), at);
  root.set(PDFName.of("Kids"), out.context.obj(pages.map((p) => p.ref)));
  root.set(PDFName.of("Count"), out.context.obj(pages.length));
}

export async function savePdf(room: PagesRoom): Promise<Uint8Array> {
  const src = room.sources[0] as PdfSource;
  const info = docOf(room.key)!.info;
  const { leaves, notes } = room.get();
  await mayChange(src);
  const forms = src.pdf.annotationStorage.size > 0;
  let bytes = forms ? await src.pdf.saveDocument() : await bytesOf(info);
  const same = leaves.length === src.count && leaves.every((l, i) => l.from === 0 && l.page === i && !l.rot);
  if (same && !Object.values(notes).some((n) => n.length)) return bytes;
  const out = await PDFDocument.load(bytes, { updateMetadata: false, password: src.password ?? "" });
  order(out, await lay(room, out, leaves, out.getPages()));
  // It had a password: it keeps it.
  if (src.password) out.encrypt({ userPassword: src.password, ownerPassword: src.password });
  // Always packed: strings outside of packs would be written unencrypted, and read as rubbish.
  bytes = await out.save({ useObjectStreams: true });
  return bytes;
}

/** Some of the pages (or all) as a PDF of their own. */
export async function exportPdf(room: PagesRoom, info: FileInfo, leaves = room.get().leaves): Promise<string | null> {
  const out = await PDFDocument.create();
  out.setCreator("Ash");
  await lay(room, out, leaves, null);
  const base = info.name.replace(/\.[^.]*$/, "");
  const all = leaves.length === room.get().leaves.length;
  return api.saveFile(`${base}${all ? "" : ` (${leaves.length === 1 ? `page ${room.get().leaves.indexOf(leaves[0]) + 1}` : `${leaves.length} pages`})`}.pdf`, await out.save({ useObjectStreams: true }));
}
