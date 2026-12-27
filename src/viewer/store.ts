// What's open in the Viewer. Rooms (a PDF, a table…) keep their state here,
// so closing the card, or going to another one, loses nothing.

import { create } from "zustand";
import type { FileInfo } from "@/bindings/FileInfo";
import type { RecentFile } from "@/bindings/RecentFile";
import { api } from "@/lib/backend";
import { kindOf, looksLikeText, type Kind } from "./kinds";

/** What a kind of file does; its view gets the same object back. */
export interface Room {
  /** The file as it is now. Without it the file can only be looked at. */
  save?(): Promise<Uint8Array>;
  /** Saving makes another kind of file (an old table becomes .xlsx). */
  saveExt?: string;
  /** After saving: read it again (its bytes changed under it). */
  again?: boolean;
  /** Other things that can be made of it, for the menu. */
  exports?: { label: string; run: () => Promise<string | null | void> }[];
  close?(): void;
}

export interface Doc {
  key: number;
  info: FileInfo;
  kind: Kind;
  room: Room | null;
  dirty: boolean;
  error: string | null;
}

interface Files {
  docs: Doc[];
  /** The open tab; 0: the shelf of what was open lately. */
  at: number;
  recent: RecentFile[];
  says: string | null;
  /** A tab that wants to close with changes in it, or a file changed elsewhere. */
  ask: { what: "close" | "changed"; key: number } | null;
}

export const useFiles = create<Files>(() => ({ docs: [], at: 0, recent: [], says: null, ask: null }));

const get = useFiles.getState;
const set = useFiles.setState;
let keys = 0;
let quiet = 0;

export function say(says: string | null, ms = 4500) {
  window.clearTimeout(quiet);
  set({ says });
  if (says) quiet = window.setTimeout(() => set({ says: null }), ms);
}

export const change = (key: number, patch: Partial<Doc>) => set((s) => ({ docs: s.docs.map((d) => (d.key === key ? { ...d, ...patch } : d)) }));
export const docOf = (key: number) => get().docs.find((d) => d.key === key);
export function dirty(key: number, on = true) {
  if (docOf(key) && docOf(key)!.dirty !== on) change(key, { dirty: on });
}

export const bytesOf = async (info: FileInfo, from = 0, len = info.size) => new Uint8Array(await api.fileRead(info.id, from, len));

export async function openInfo(info: FileInfo) {
  const known = get().docs.find((d) => d.info.id === info.id);
  if (known) return set({ at: known.key });
  let kind = kindOf(info.ext, info.name);
  if (kind === "other") {
    const head = await bytesOf(info, 0, 8192).catch(() => null);
    if (head && looksLikeText(head)) kind = "text";
    else if (head && String.fromCharCode(...head.subarray(0, 5)) === "%PDF-") kind = "pdf";
    else if (head && head[0] === 0x50 && head[1] === 0x4b && head[2] === 3) kind = "archive";
  }
  // Raw photos and the like that turn out to be something else are rare; the room says so.
  const doc: Doc = { key: ++keys, info, kind, room: null, dirty: false, error: null };
  set((s) => ({ docs: [...s.docs, doc], at: doc.key }));
}

export async function openAll(infos: FileInfo[]) {
  for (const i of infos) await openInfo(i);
}

export async function pick() {
  try {
    await openAll(await api.filesPick());
  } catch (e) {
    say(String(e));
  }
}

export async function again(path: string) {
  try {
    await openInfo(await api.fileAgain(path));
  } catch (e) {
    say(String(e));
  }
}

/** Another file in this tab's place (the next chapter). */
export async function replace(key: number, info: FileInfo) {
  await openInfo(info);
  const d = docOf(key);
  if (d && !d.dirty && get().at !== key) shut(key);
}

export function shut(key: number, sure = false) {
  const d = docOf(key);
  if (!d) return;
  if (d.dirty && !sure) return set({ ask: { what: "close", key }, at: key });
  d.room?.close?.();
  api.fileClose(d.info.id).catch(() => {});
  set((s) => {
    const i = s.docs.findIndex((x) => x.key === key);
    const docs = s.docs.filter((x) => x.key !== key);
    return { docs, at: s.at === key ? (docs[Math.min(i, docs.length - 1)]?.key ?? 0) : s.at, ask: null };
  });
}

/** Read it again from the disk. */
export function reload(key: number, info?: FileInfo) {
  const d = docOf(key);
  if (!d) return;
  d.room?.close?.();
  change(key, { room: null, dirty: false, error: null, ...(info ? { info: { ...info, mark: d.info.mark } } : {}) });
}

const renamed = (name: string, ext: string) => `${name.replace(/\.[^.]*$/, "")}.${ext}`;

export async function save(key: number, how: "over" | "anyway" | "as" = "over"): Promise<boolean> {
  const d = docOf(key);
  if (!d?.room?.save) return false;
  const { room, info } = d;
  const as = how === "as" || info.loose || info.readOnly || (room.saveExt && room.saveExt !== info.ext);
  set({ ask: null });
  say("Saving…", 60_000);
  try {
    const bytes = await room.save!();
    let now: FileInfo | null;
    if (as) {
      now = await api.fileSaveAs(info.id, room.saveExt ? renamed(info.name, room.saveExt) : info.name, bytes);
      if (!now) return say(null), false;
    } else now = await api.fileSave(info.id, bytes, how === "anyway");
    const mark = docOf(key)?.info.mark ?? info.mark;
    change(key, { info: { ...now, mark }, kind: kindOf(now.ext, now.name), dirty: false });
    if (room.again || (room.saveExt && as)) reload(key, now);
    say(as ? `Saved as “${now.name}”` : "Saved");
    return true;
  } catch (e) {
    if (String(e) === "changed") {
      say(null);
      set({ ask: { what: "changed", key } });
    } else say(`It wasn't saved. ${e instanceof Error ? e.message : e}`, 9000);
    return false;
  }
}

export async function undoSave(key: number) {
  const d = docOf(key);
  if (!d) return;
  try {
    reload(key, await api.fileUndo(d.info.id));
    say("Back to how it was before it was saved");
  } catch (e) {
    say(String(e));
  }
}

/** Where you are in it, for next time. */
export function mark(key: number, mark: unknown, read: number, cover?: string) {
  const d = docOf(key);
  if (!d || d.info.loose) return;
  const text = mark === undefined ? null : JSON.stringify(mark);
  d.info.mark = text ?? d.info.mark;
  api.fileMark(d.info.id, text, cover ?? null, read).catch(() => {});
}

export function marked<T>(info: FileInfo): Partial<T> {
  try {
    return (info.mark ? JSON.parse(info.mark) : {}) as Partial<T>;
  } catch {
    return {};
  }
}

export async function lately() {
  set({ recent: await api.filesRecent().catch(() => []) });
}
