// The boards, the tool in your hand, and undo. Boards are saved a moment
// after each change, so closing the card never loses a line.

import { create } from "zustand";
import { api } from "@/lib/backend";
import { newBoard, readBoard, SIZES, type Board, type BoardKind, type Item, type Paper, type Pen, type ShapeKind, type Tool } from "./model";

interface Desk {
  ready: boolean;
  boards: Board[];
  at: string;
  tool: Tool;
  /** What shapes and text are drawn with goes by the last pen. */
  pen: Pen;
  shape: ShapeKind;
  fill: boolean;
  color: string;
  /** Which of the four widths, for each kind of tool. */
  width: Record<keyof typeof SIZES, number>;
  /** The thing that's selected on the board. */
  picked: number | null;
  /** Boards ticked for one PDF (null: not choosing). */
  chosen: string[] | null;
  /** A board just thrown away, for a moment. */
  gone: { board: Board; at: number } | null;
  /** Undo and redo have something to do. */
  steps: number;
}

export const useDesk = create<Desk>(() => ({
  ready: false,
  boards: [],
  at: "",
  tool: "pen",
  pen: "pen",
  shape: "rect",
  fill: false,
  color: "ink",
  width: { pen: 1, fine: 1, wide: 1, eraser: 1, duster: 1, shape: 1, text: 1 },
  picked: null,
  chosen: null,
  gone: null,
  steps: 0,
}));

const desk = useDesk.getState;
const set = useDesk.setState;

export const current = (s: Desk = desk()) => s.boards.find((b) => b.id === s.at) ?? s.boards[0];

// ───────────── keeping ─────────────

const dirty = new Set<string>();
let saving = 0;

function keep(id: string) {
  dirty.add(id);
  window.clearTimeout(saving);
  saving = window.setTimeout(flush, 700);
}

export function flush() {
  window.clearTimeout(saving);
  for (const id of dirty) {
    const b = desk().boards.find((x) => x.id === id);
    if (b) api.boardSave(b.id, JSON.stringify(b)).catch(() => keep(id));
  }
  dirty.clear();
}

let loading: Promise<void> | null = null;

export function loadBoards(): Promise<void> {
  return (loading ??= (async () => {
    const texts = await api.boardsList().catch(() => [] as string[]);
    const boards = texts.map(readBoard).filter((b): b is Board => !!b);
    if (!boards.length) boards.push(newBoard("green", 1));
    const last = boards.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
    set({ boards, at: last.id, ready: true });
  })());
}

// ───────────── undo ─────────────

const undone: Record<string, { back: Item[][]; on: Item[][] }> = {};
const steps = (id: string) => (undone[id] ??= { back: [], on: [] });

export const canUndo = () => (undone[desk().at]?.back.length ?? 0) > 0;
export const canRedo = () => (undone[desk().at]?.on.length ?? 0) > 0;

function put(id: string, patch: Partial<Board>) {
  set((s) => ({ boards: s.boards.map((b) => (b.id === id ? { ...b, ...patch, updatedAt: Date.now() } : b)), steps: s.steps + 1 }));
  keep(id);
}

/** Change what's on the board. `quiet`: part of the step before. */
export function edit(items: Item[], quiet = false) {
  const b = current();
  if (!b) return;
  const u = steps(b.id);
  if (!quiet) {
    u.back.push(b.items);
    if (u.back.length > 120) u.back.shift();
    u.on = [];
  }
  put(b.id, { items });
}

export function undo(on = false) {
  const b = current();
  if (!b) return;
  const u = steps(b.id);
  const [from, to] = on ? [u.on, u.back] : [u.back, u.on];
  const items = from.pop();
  if (!items) return;
  to.push(b.items);
  set({ picked: null });
  put(b.id, { items });
}

let ids = Date.now();
export const nextId = () => ++ids;

// ───────────── boards ─────────────

export function addBoard(like = current()) {
  const names = desk().boards.map((b) => Number(/(\d+)$/.exec(b.name)?.[1] ?? 0));
  const b = newBoard(like?.kind ?? "green", Math.max(0, ...names) + 1, like?.paper);
  set((s) => {
    const i = s.boards.findIndex((x) => x.id === s.at);
    return { boards: [...s.boards.slice(0, i + 1), b, ...s.boards.slice(i + 1)], at: b.id, picked: null };
  });
  keep(b.id);
  order();
}

export function copyBoard(id: string) {
  const b = desk().boards.find((x) => x.id === id);
  if (!b) return;
  const c = { ...newBoard(b.kind, 1, b.paper), name: `${b.name} copy`, items: b.items };
  set((s) => {
    const i = s.boards.findIndex((x) => x.id === id);
    return { boards: [...s.boards.slice(0, i + 1), c, ...s.boards.slice(i + 1)], at: c.id, picked: null };
  });
  keep(c.id);
  order();
}

export function removeBoard(id: string) {
  const { boards, at } = desk();
  const i = boards.findIndex((b) => b.id === id);
  if (i < 0) return;
  dirty.delete(id);
  const rest = boards.filter((b) => b.id !== id);
  if (!rest.length) rest.push(newBoard(boards[i].kind, 1));
  set((s) => ({ boards: rest, at: at === id ? rest[Math.min(i, rest.length - 1)].id : at, picked: null, gone: boards[i].items.length ? { board: boards[i], at: i } : null, chosen: s.chosen?.filter((c) => c !== id) ?? null }));
  api.boardDelete(id).catch(() => {});
  if (rest.length === 1) keep(rest[0].id);
  order();
}

export function bringBack() {
  const { gone, boards } = desk();
  if (!gone) return;
  set({ boards: [...boards.slice(0, gone.at), gone.board, ...boards.slice(gone.at)], at: gone.board.id, gone: null });
  keep(gone.board.id);
  order();
}

export function moveBoard(id: string, to: number) {
  set((s) => {
    const b = s.boards.find((x) => x.id === id);
    if (!b) return s;
    const rest = s.boards.filter((x) => x.id !== id);
    return { boards: [...rest.slice(0, to), b, ...rest.slice(to)] };
  });
  order();
}

/** The boards stay in their order. */
function order() {
  api.boardsOrder(desk().boards.map((b) => b.id)).catch(() => {});
}

export const setBoard = (patch: Partial<Pick<Board, "kind" | "paper" | "name">>) => current() && put(current()!.id, patch);
export const setKind = (kind: BoardKind) => setBoard({ kind });
export const setPaper = (paper: Paper) => setBoard({ paper });

export function go(id: string) {
  set({ at: id, picked: null });
}

export function take(tool: Tool) {
  set((s) => ({ tool, picked: null, pen: tool === "pen" || tool === "fine" || tool === "wide" ? tool : s.pen }));
}

/** The four widths belong to what's in your hand. */
export const sizeKey = (tool: Tool): keyof typeof SIZES => (tool === "select" || tool === "laser" ? "pen" : tool);
export const sizeOf = (s: Desk) => SIZES[sizeKey(s.tool)][s.width[sizeKey(s.tool)]];

/** Something from elsewhere in Ash (a page, a picture) to draw on. */
export async function putPicture(src: string, w: number, h: number, fresh = false) {
  await loadBoards();
  if (fresh && current()!.items.length) addBoard({ ...current()!, kind: "white", paper: "plain" });
  const k = Math.min(1500 / w, 960 / h, 1.5);
  const [iw, ih] = [w * k, h * k];
  const id = nextId();
  edit([...current()!.items, { t: "image", id, x: (1920 - iw) / 2, y: (1080 - ih) / 2, w: iw, h: ih, src }]);
  set(fresh ? { tool: "pen" } : { tool: "select", picked: id });
}
