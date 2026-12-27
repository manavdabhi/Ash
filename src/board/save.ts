// A board as a picture, several as one PDF.

import { api } from "@/lib/backend";
import { render } from "./draw";
import type { Board } from "./model";

const bytesOf = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Uint8Array>((ok, no) => c.toBlob(async (b) => (b ? ok(new Uint8Array(await b.arrayBuffer())) : no(new Error("The picture couldn't be made."))), type, q));

const named = (b: Board) => b.name.trim() || "Board";

/** `null`: cancelled. Otherwise where it went. */
export async function saveImage(b: Board): Promise<string | null> {
  return api.saveFile(`${named(b)}.png`, await bytesOf(await render(b, 3840), "image/png"));
}

export async function boardsPdf(boards: Board[]): Promise<Uint8Array> {
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const pdf = await PDFDocument.create();
  pdf.setTitle(boards.length === 1 ? named(boards[0]) : "Boards");
  pdf.setCreator("Ash");
  for (const b of boards) {
    const img = await pdf.embedJpg(await bytesOf(await render(b, 2880), "image/jpeg", 0.93));
    pdf.addPage([960, 540]).drawImage(img, { x: 0, y: 0, width: 960, height: 540 });
  }
  return pdf.save();
}

export async function savePdf(boards: Board[]): Promise<string | null> {
  return api.saveFile(`${boards.length === 1 ? named(boards[0]) : `${named(boards[0])} to ${named(boards.at(-1)!)}`}.pdf`, await boardsPdf(boards));
}
