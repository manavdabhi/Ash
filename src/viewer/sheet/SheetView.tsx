// The table: only the cells you see are drawn, so a hundred thousand rows
// scroll like ten.

import { BarChart3, ChartLine, ChevronDown, ChevronUp, Filter, MessageCircleQuestion, Redo2, Undo2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointer } from "react";
import { api } from "@/lib/backend";
import { decode, encode, type Decoded } from "../kinds";
import { askAbout, Dock, Sep, Tool, useKeys } from "../parts";
import { bytesOf, dirty, say, type Doc, type Room } from "../store";
import { fromPlain, readCsv, readXlsx, shift, writeCsv, writeXlsx, type Book, type Cell, type CsvLook } from "./book";
import { colName, nameOf } from "./formula";

interface Sel {
  r: number;
  c: number;
  /** The other corner. */
  r2: number;
  c2: number;
}

class SheetRoom implements Room {
  at = 0;
  sel: Sel[] = [];
  scroll = [0, 0];
  widths = new Map<string, number>();
  save?: () => Promise<Uint8Array>;
  saveExt?: string;
  exports: Room["exports"];
  constructor(
    readonly doc: Doc,
    readonly book: Book,
    csv?: { look: CsvLook; how: Decoded },
  ) {
    this.at = Math.max(0, book.sheets.findIndex((s) => !s.hidden));
    const base = doc.info.name.replace(/\.[^.]*$/, "");
    const asXlsx = { label: "Save as Excel (.xlsx)…", run: async () => api.saveFile(`${base}.xlsx`, writeXlsx(book)) };
    const asCsv = { label: "This sheet as .csv…", run: async () => api.saveFile(`${base}${book.sheets.length > 1 ? ` ${book.sheets[this.at].name}` : ""}.csv`, new TextEncoder().encode(`\ufeff${writeCsv(book, { sep: ",", quoted: false, last: true }, this.at)}`)) };
    if (csv) {
      this.save = async () => encode({ ...csv.how, text: writeCsv(book, csv.look) });
      this.exports = [asXlsx];
    } else if (book.save) {
      this.save = async () => book.save!();
      this.exports = [asCsv];
    } else {
      this.saveExt = "xlsx";
      this.save = async () => writeXlsx(book);
      this.exports = [asXlsx, asCsv];
    }
  }
}

export async function open(doc: Doc): Promise<Room> {
  const { ext, name } = doc.info;
  if (["xls", "xlsb", "ods"].includes(ext)) return new SheetRoom(doc, fromPlain(await api.fileSheets(doc.info.id)));
  if (doc.info.size > 120e6) throw new Error("This table is too large to show here (over 120 MB).");
  const bytes = await bytesOf(doc.info);
  if (ext === "xlsx" || ext === "xlsm") {
    // Old tables sometimes carry the new name.
    if (bytes[0] !== 0x50) return new SheetRoom(doc, fromPlain(await api.fileSheets(doc.info.id)));
    return new SheetRoom(doc, readXlsx(bytes));
  }
  const how = decode(bytes);
  const { book, look } = readCsv(how.text, name.replace(/\.[^.]*$/, ""), ext === "tsv");
  return new SheetRoom(doc, book, { look, how });
}

export { SheetView as View };

const RH = 24;
const HEAD = 46;

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 140;
};

function SheetView({ doc, room }: { doc: Doc; room: SheetRoom }) {
  const { book } = room;
  const [at, setAt] = useState(room.at);
  const [version, setVersion] = useState(book.version);
  const sheet = book.sheets[at];
  const [sel, setSel] = useState<Sel>(room.sel[at] ?? { r: 0, c: 0, r2: 0, c2: 0 });
  const [edit, setEdit] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 800, h: 400 });
  const [scroll, setScroll] = useState({ x: 0, y: 0 });
  const [sort, setSort] = useState<{ c: number; down: boolean } | null>(null);
  const [q, setQ] = useState<string | null>(null);
  const [chart, setChart] = useState<"bars" | "line" | null>(null);
  const [wide, setWide] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef(false);
  room.sel[at] = sel;

  const cols = Math.max(sheet.cols + 3, 12);
  const width = (c: number) => room.widths.get(`${at}.${c}`) ?? sheet.widths.get(c) ?? guess[c] ?? 92;
  const guess = useMemo(() => {
    // As wide as what's in the first rows.
    const w: number[] = [];
    for (let c = 0; c < Math.min(sheet.cols, 200); c++) {
      let n = 6;
      // The first ones, and some from all over it.
      const far = Math.max(1, Math.floor(sheet.rows / 60));
      for (let i = 0; i < 120; i++) {
        const r = i < 60 ? i : sheet.rows - 1 - (i - 60) * far;
        if (r >= sheet.rows || r < 0) continue;
        n = Math.max(n, Math.min(38, book.text(at, r, c).length));
      }
      w[c] = n * 7.2 + 22;
    }
    return w;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);
  const lefts = useMemo(() => {
    const l = [0];
    for (let c = 0; c < cols; c++) l.push(l[c] + width(c));
    return l;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cols, wide, at, guess, room]);

  /** Which row of the table each line shows (sorted, or only what you look for). */
  const lines = useMemo(() => {
    const top = Math.max(sheet.frozen.r, sort || q ? 1 : 0);
    if (!sort && !q) return null;
    let rows = Array.from({ length: Math.max(0, sheet.rows - top) }, (_, i) => i + top);
    if (q) rows = rows.filter((r) => Array.from({ length: sheet.cols }, (_, c) => book.text(at, r, c)).join("\n").toLowerCase().includes(q.toLowerCase()));
    if (sort) {
      const key = (r: number) => {
        const v = book.value(at, r, sort.c);
        const n = typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
        return Number.isNaN(n) ? v : n;
      };
      const all = new Map(rows.map((r) => [r, key(r)]));
      const col = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
      rows.sort((a, b) => {
        const [x, y] = [all.get(a)!, all.get(b)!];
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
        const o = typeof x === "number" && typeof y === "number" ? x - y : typeof x === typeof y ? col.compare(String(x), String(y)) : typeof x === "number" ? -1 : 1;
        return sort.down ? -o : o;
      });
    }
    return [...Array.from({ length: top }, (_, i) => i), ...rows];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, sort, q, version, at]);
  const count = lines ? lines.length : sheet.rows + 40;
  const rowOf = (line: number) => (lines ? lines[line] : line);

  useEffect(() => {
    const el = host.current!;
    const o = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const told = () => {
    setVersion(book.version);
    dirty(doc.key, book.canUndo);
  };
  const put = (text: string, r = rowOf(sel.r), c = sel.c) => {
    if (text === book.typed(at, r, c)) return;
    book.change(at, [{ r, c, cell: book.understand(text, sheet.get(r, c)) }]);
    told();
  };
  const show = (s: Sel) => {
    const el = host.current!;
    const [x, y] = [lefts[s.c2] ?? 0, s.r2 * RH];
    const [fx, fy] = [lefts[sheet.frozen.c], sheet.frozen.r * RH];
    if (s.c2 >= sheet.frozen.c) {
      if (x - fx < el.scrollLeft) el.scrollLeft = x - fx;
      else if (x + width(s.c2) + HEAD > el.scrollLeft + el.clientWidth - 12) el.scrollLeft = x + width(s.c2) + HEAD - el.clientWidth + 14;
    }
    if (s.r2 >= sheet.frozen.r) {
      if (y - fy < el.scrollTop) el.scrollTop = y - fy;
      else if (y + RH * 2 > el.scrollTop + el.clientHeight - 60) el.scrollTop = y + RH * 2 - el.clientHeight + 62;
    }
  };
  const move = (dr: number, dc: number, more = false) => {
    const r = Math.max(0, Math.min(count - 1, sel.r2 + dr));
    const c = Math.max(0, Math.min(cols - 1, sel.c2 + dc));
    const s = more ? { ...sel, r2: r, c2: c } : { r, c, r2: r, c2: c };
    setSel(s);
    show(s);
  };
  const finish = (dr = 0, dc = 0) => {
    if (edit !== null) put(edit);
    setEdit(null);
    host.current?.focus();
    if (dr || dc) move(dr, dc);
  };
  const area = { r1: Math.min(sel.r, sel.r2), r2: Math.max(sel.r, sel.r2), c1: Math.min(sel.c, sel.c2), c2: Math.max(sel.c, sel.c2) };
  const each = (f: (r: number, c: number, line: number) => void) => {
    for (let l = area.r1; l <= Math.min(area.r2, count - 1); l++) for (let c = area.c1; c <= area.c2; c++) f(rowOf(l), c, l);
  };
  const tsv = () => {
    const out: string[][] = [];
    each((r, c, l) => ((out[l - area.r1] ??= [])[c - area.c1] = book.text(at, r, c)));
    return out.map((r) => r.join("\t")).join("\n");
  };
  /** What Ash itself copied: formulas move along. */
  const kept = useRef<{ text: string; cells: (Cell | undefined)[][]; r: number; c: number } | null>(null);
  const copy = () => {
    const cells: (Cell | undefined)[][] = [];
    each((r, c, l) => ((cells[l - area.r1] ??= [])[c - area.c1] = sheet.get(r, c)));
    const text = tsv();
    kept.current = { text, cells, r: rowOf(area.r1), c: area.c1 };
    navigator.clipboard.writeText(text).catch(() => say("Windows didn't let Ash copy."));
  };
  const clear = () => {
    const list: { r: number; c: number; cell: Cell | null }[] = [];
    each((r, c) => {
      const old = sheet.get(r, c);
      if (old && (old.v !== null || old.f)) list.push({ r, c, cell: old.s === undefined ? null : { v: null, s: old.s } });
    });
    book.change(at, list);
    told();
  };
  const paste = (text: string) => {
    const k = kept.current;
    const own = k && k.text.replace(/\r/g, "") === text.replace(/\r/g, "").replace(/\n$/, "") ? k : null;
    const rows = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    const list: { r: number; c: number; cell: Cell | null }[] = [];
    rows.forEach((row, i) =>
      row.forEach((t, j) => {
        const [r, c] = [rowOf(area.r1 + i) ?? sheet.rows + i, area.c1 + j];
        const from = own?.cells[i]?.[j];
        const old = sheet.get(r, c);
        list.push({ r, c, cell: from?.f ? { v: null, f: shift(from.f, r - (own!.r + i), c - (own!.c + j)), s: old?.s ?? from.s } : own ? (from ? { ...from, s: old?.s ?? from.s } : null) : book.understand(t, old) });
      }),
    );
    book.change(at, list);
    told();
    setSel({ r: area.r1, c: area.c1, r2: area.r1 + rows.length - 1, c2: area.c1 + Math.max(...rows.map((r) => r.length)) - 1 });
  };
  const undo = (on = false) => {
    const s = book.undo(on);
    if (s === null) return;
    if (s !== at) go(s);
    told();
  };
  const go = (i: number) => {
    room.scroll = [0, 0];
    room.at = i;
    setAt(i);
    setSel(room.sel[i] ?? { r: 0, c: 0, r2: 0, c2: 0 });
    setSort(null);
    setQ(null);
    host.current?.scrollTo(0, 0);
  };

  useEffect(() => {
    const p = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea")) return;
      const t = e.clipboardData?.getData("text/plain");
      if (!t) return;
      e.preventDefault();
      paste(t);
    };
    window.addEventListener("paste", p);
    return () => window.removeEventListener("paste", p);
  });

  useKeys((e, k) => {
    if (edit !== null) return false;
    if (e.ctrlKey || e.metaKey) {
      if (k === "z") return undo(e.shiftKey), true;
      if (k === "y") return undo(true), true;
      if (k === "c") return copy(), true;
      if (k === "x") return copy(), clear(), true;
      if (k === "a") return setSel({ r: 0, c: 0, r2: Math.max(0, sheet.rows - 1), c2: Math.max(0, sheet.cols - 1) }), true;
      if (k === "f") return setQ(q ?? ""), true;
      if (k === "home") return move(-1e9, -1e9), true;
      if (k === "end") return move(sheet.rows - 1 - sel.r2, sheet.cols - 1 - sel.c2), true;
      if (k.startsWith("arrow")) return move(k === "arrowdown" ? Math.max(0, sheet.rows - 1 - sel.r2) : k === "arrowup" ? -1e9 : 0, k === "arrowright" ? Math.max(0, sheet.cols - 1 - sel.c2) : k === "arrowleft" ? -1e9 : 0, e.shiftKey), true;
      return false;
    }
    if (k.startsWith("arrow")) return move(k === "arrowdown" ? 1 : k === "arrowup" ? -1 : 0, k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0, e.shiftKey), true;
    if (k === "pagedown" || k === "pageup") return move((k === "pagedown" ? 1 : -1) * Math.floor(box.h / RH - 3), 0, e.shiftKey), true;
    if (k === "tab") return move(0, e.shiftKey ? -1 : 1), true;
    if (k === "enter" || k === "f2") return setEdit(book.typed(at, rowOf(sel.r), sel.c)), true;
    if (k === "delete" || k === "backspace") return clear(), true;
    if (k === "escape" && chart) return setChart(null), true;
    if (e.key.length === 1 && !e.altKey) return setSel({ ...sel, r2: sel.r, c2: sel.c }), setEdit(e.key), true;
    return false;
  });

  // ───── what's seen ─────
  const [fr, fc] = [sheet.frozen.r, sheet.frozen.c];
  const r0 = Math.max(fr, fr + Math.floor(scroll.y / RH) - 3);
  const r1 = Math.min(count - 1, fr + Math.ceil((scroll.y + box.h) / RH) + 3);
  let c0 = fc;
  while (c0 < cols - 1 && lefts[c0 + 1] - lefts[fc] < scroll.x) c0++;
  let c1 = c0;
  while (c1 < cols - 1 && lefts[c1] - lefts[fc] < scroll.x + box.w) c1++;
  const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  const merged = (r: number, c: number) => (lines ? undefined : sheet.merges.find((m) => r >= m.r1 && r <= m.r2 && c >= m.c1 && c <= m.c2));

  const cell = (line: number, c: number) => {
    const r = rowOf(line);
    const m = merged(r, c);
    if (m && (m.r1 !== r || m.c1 !== c)) return null;
    const it = sheet.get(r, c);
    if (!it && !m) return null;
    const s = book.style(it);
    const v = it ? book.value(at, r, c) : null;
    const text = it ? book.text(at, r, c) : "";
    const n = typeof v === "number";
    const align = s.align === "center" || s.align === "right" || s.align === "left" ? s.align : n ? "right" : undefined;
    const ink = s.fill ? (s.color ?? "#16151c") : s.color && light(s.color) ? s.color : undefined;
    const w = m ? lefts[Math.min(m.c2 + 1, cols)] - lefts[m.c1] : width(c);
    // Long words run on over empty neighbours, as in Excel.
    let over = w;
    if (!n && !m && !s.fill && !s.wrap && text.length * 7 > w) for (let x = c + 1; x < cols && x < c + 12 && !sheet.get(r, x)?.v && !sheet.get(r, x)?.f && !book.style(sheet.get(r, x)).fill; x++) over += width(x);
    return (
      <div key={`${line}.${c}`} className={`cell${typeof v === "string" && v.startsWith("#") && it?.f ? " is-bad" : ""}`} style={{ left: lefts[c], top: line * RH, width: over, height: m ? (m.r2 - m.r1 + 1) * RH : RH, textAlign: align as never, fontWeight: s.bold ? 700 : undefined, fontStyle: s.italic ? "italic" : undefined, color: ink, background: s.fill }}>
        {n && text.length * 7.4 > w ? "#".repeat(Math.max(2, Math.floor(w / 9))) : text}
      </div>
    );
  };
  const mark = (a: number, b: number) => <i className="cells__sel" style={{ left: lefts[a], top: area.r1 * RH, width: lefts[Math.min(b + 1, cols)] - lefts[a], height: (area.r2 - area.r1 + 1) * RH }} />;
  const where = (e: RPointer): [number, number] => {
    const b = host.current!.getBoundingClientRect();
    const k = host.current!.offsetWidth / b.width;
    let x = (e.clientX - b.left) * k - HEAD;
    let y = (e.clientY - b.top) * k - RH;
    if (x > lefts[fc]) x += scroll.x;
    if (y > fr * RH) y += scroll.y;
    let c = 0;
    while (c < cols - 1 && lefts[c + 1] <= x) c++;
    return [Math.max(0, Math.min(count - 1, Math.floor(y / RH))), c];
  };

  const stats = useMemo(() => {
    let [n, sum, any, min, max] = [0, 0, 0, Infinity, -Infinity];
    if ((area.r2 - area.r1 + 1) * (area.c2 - area.c1 + 1) > 400_000) return null;
    each((r, c) => {
      let v = book.value(at, r, c);
      if (typeof v === "string" && sheet.get(r, c)?.s === 1 && !book.save) v = Number(v);
      if (v !== null && v !== "") any++;
      if (typeof v !== "number") return;
      n++;
      sum += v;
      min = Math.min(min, v);
      max = Math.max(max, v);
    });
    return { n, sum, any, min, max };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, version, at, lines]);
  const nice = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 3 });
  const here = rowOf(sel.r) ?? sel.r;
  const layer = (rows: number[], cs: number[]) => rows.flatMap((l) => cs.map((c) => cell(l, c)));
  // A wide merged cell that began to the left or above of what's seen.
  const extra = sheet.merges.filter((m) => !lines && m.r1 <= r1 && m.r2 >= r0 && m.c1 <= c1 && m.c2 >= c0 && (m.r1 < r0 || m.c1 < c0));

  return (
    <div className="vroom table">
      <div className="table__bar">
        <b>{nameOf(here, sel.c)}</b>
        <input
          ref={input}
          aria-label="What's in the cell"
          spellCheck={false}
          value={edit ?? book.typed(at, here, sel.c)}
          onFocus={() => edit === null && setEdit(book.typed(at, here, sel.c))}
          onChange={(e) => setEdit(e.target.value)}
          onBlur={() => finish()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") finish(1);
            else if (e.key === "Escape") {
              setEdit(null);
              host.current?.focus();
            }
          }}
        />
        {q !== null ? (
          <label className="linkbox">
            <Filter size={12} />
            <input autoFocus placeholder="Only rows with…" value={q} onChange={(e) => (setQ(e.target.value), setSel({ r: 0, c: sel.c, r2: 0, c2: sel.c }))} onKeyDown={(e) => (e.stopPropagation(), e.key === "Escape" && (setQ(null), host.current?.focus()))} />
            <button title="Show all" onClick={() => setQ(null)}>
              <X size={12} />
            </button>
          </label>
        ) : null}
      </div>
      <div
        className="table__host no-slide"
        ref={host}
        tabIndex={-1}
        onScroll={(e) => setScroll({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop })}
        onPointerDown={(e) => {
          const t = e.target as HTMLElement;
          if (e.button || t.closest("button, input, .grip")) return;
          const b = host.current!.getBoundingClientRect();
          if (e.clientX > b.left + host.current!.clientWidth || e.clientY > b.top + host.current!.clientHeight) return;
          if (edit !== null) finish();
          const [r, c] = where(e);
          if (t.closest(".table__nums")) setSel({ r, c: 0, r2: r, c2: Math.max(0, sheet.cols - 1) });
          else setSel(e.shiftKey ? { ...sel, r2: r, c2: c } : { r, c, r2: r, c2: c });
          drag.current = true;
          host.current!.setPointerCapture(e.pointerId);
          host.current!.focus({ preventScroll: true });
        }}
        onPointerMove={(e) => {
          if (!drag.current || !(e.buttons & 1)) return;
          const [r2, c2] = where(e);
          if (r2 !== sel.r2 || c2 !== sel.c2) setSel({ ...sel, r2, c2 });
        }}
        onPointerUp={() => (drag.current = false)}
        onDoubleClick={(e) => !(e.target as HTMLElement).closest(".table__heads, .table__nums") && setEdit(book.typed(at, here, sel.c))}
      >
        <div className="table__all" style={{ width: lefts[cols] + HEAD, height: (count + 1) * RH + 64 }}>
          <div className="table__heads" style={{ height: RH }}>
            {[...range(0, fc - 1), ...range(c0, c1)].map((c) => (
              <div key={c} className={`hcell${c >= area.c1 && c <= area.c2 ? " is-on" : ""}`} style={{ left: HEAD + lefts[c] + (c < fc ? scroll.x : 0), width: width(c), zIndex: c < fc ? 3 : undefined }}>
                <button title="Click: this column. Again: sort by it (the file stays as it is)." onClick={() => {
                  const whole = area.c1 === c && area.c2 === c && area.r1 === 0 && area.r2 >= count - 1;
                  if (whole || sort?.c === c) setSort(sort?.c === c ? (sort.down ? null : { c, down: true }) : { c, down: false });
                  setSel({ r: 0, c, r2: count - 1, c2: c });
                }}>
                  {colName(c)} {sort?.c === c ? sort.down ? <ChevronDown size={11} /> : <ChevronUp size={11} /> : null}
                </button>
                <i
                  className="grip"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const [x, w] = [e.clientX, width(c)];
                    const el = e.currentTarget;
                    el.setPointerCapture(e.pointerId);
                    el.onpointermove = (m) => {
                      room.widths.set(`${at}.${c}`, Math.max(24, w + m.clientX - x));
                      setWide((n) => n + 1);
                    };
                    el.onpointerup = () => (el.onpointermove = null);
                  }}
                />
              </div>
            ))}
            <i className="table__corner" style={{ width: HEAD, height: RH }} />
          </div>
          <div className="table__nums" style={{ width: HEAD }}>
            {[...range(0, fr - 1), ...range(r0, r1)].map((l) => (
              <span key={l} className={l >= area.r1 && l <= area.r2 ? "is-on" : ""} style={{ top: RH * l + (l < fr ? scroll.y : 0), height: RH, zIndex: l < fr ? 2 : undefined }}>
                {rowOf(l) + 1}
              </span>
            ))}
          </div>
          <div className="cells" style={{ left: HEAD, top: RH, width: lefts[cols], height: count * RH }}>
            {layer(range(r0, r1), range(c0, c1))}
            {extra.map((m) => cell(m.r1, m.c1))}
            {mark(area.c1, area.c2)}
            {edit !== null && document.activeElement !== input.current ? (
              <input
                className="cells__type"
                autoFocus
                spellCheck={false}
                value={edit}
                style={{ left: lefts[sel.c], top: sel.r * RH, minWidth: width(sel.c), width: `${edit.length + 3}ch`, height: RH }}
                onPointerDown={(e) => e.stopPropagation()}
                onChange={(e) => setEdit(e.target.value)}
                onBlur={() => finish()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") finish(e.shiftKey ? -1 : 1);
                  else if (e.key === "Tab") (e.preventDefault(), finish(0, e.shiftKey ? -1 : 1));
                  else if (e.key === "Escape") (setEdit(null), host.current?.focus());
                }}
              />
            ) : null}
          </div>
          {fr ? (
            <div className="cells cells--top" style={{ left: HEAD, top: RH + scroll.y, width: lefts[cols], height: fr * RH }}>
              {layer(range(0, fr - 1), range(c0, c1))}
              {area.r1 < fr ? mark(area.c1, area.c2) : null}
            </div>
          ) : null}
          {fc ? (
            <div className="cells cells--left" style={{ left: HEAD + scroll.x, top: RH, width: lefts[fc], height: count * RH }}>
              {layer(range(r0, r1), range(0, fc - 1))}
              {area.c1 < fc ? mark(area.c1, area.c2) : null}
            </div>
          ) : null}
          {fr && fc ? (
            <div className="cells cells--both" style={{ left: HEAD + scroll.x, top: RH + scroll.y, width: lefts[fc], height: fr * RH }}>
              {layer(range(0, fr - 1), range(0, fc - 1))}
              {area.r1 < fr && area.c1 < fc ? mark(area.c1, area.c2) : null}
            </div>
          ) : null}
        </div>
      </div>
      {chart ? <Chart book={book} at={at} rows={range(area.r1, Math.min(area.r2, count - 1, area.r1 + 399)).map(rowOf)} c1={area.c1} c2={area.c2} kind={chart} close={() => setChart(null)} /> : null}
      <Dock busy={!!chart || (stats?.n ?? 0) > 1}>
        {book.sheets.length > 1 ? (
          <span className="table__tabs hscroll">
            {book.sheets.map((s, i) => (s.hidden ? null : (
              <button key={s.name} className={i === at ? "is-on" : ""} onClick={() => go(i)}>
                {s.name}
              </button>
            )))}
          </span>
        ) : null}
        {book.sheets.length > 1 ? <Sep /> : null}
        <Tool title="Undo (Ctrl Z)" disabled={!book.canUndo} onClick={() => undo()}>
          <Undo2 size={14} />
        </Tool>
        <Tool title="Redo (Ctrl Y)" disabled={!book.canRedo} onClick={() => undo(true)}>
          <Redo2 size={14} />
        </Tool>
        <Sep />
        <Tool on={q !== null} title="Only rows with… (Ctrl F)" onClick={() => setQ(q === null ? "" : null)}>
          <Filter size={14} />
        </Tool>
        <Tool on={chart === "bars"} title="Bars of what's selected" onClick={() => setChart(chart === "bars" ? null : "bars")}>
          <BarChart3 size={15} />
        </Tool>
        <Tool on={chart === "line"} title="A line of what's selected" onClick={() => setChart(chart === "line" ? null : "line")}>
          <ChartLine size={15} />
        </Tool>
        <Tool title="Ask about what's selected" onClick={() => askAbout(tsv().slice(0, 5000), "Here is part of a table. Tell me what stands out in it:")}>
          <MessageCircleQuestion size={15} />
        </Tool>
        <Sep />
        <span className="vdock__say">
          {stats && stats.n > 1 ? (
            <>
              Sum <b>{nice(stats.sum)}</b> · Average <b>{nice(stats.sum / stats.n)}</b> · {nice(stats.min)} to {nice(stats.max)} · {stats.n}
            </>
          ) : (
            `${sheet.rows.toLocaleString()} rows × ${sheet.cols}${lines ? ` · ${(lines.length - Math.max(fr, 1)).toLocaleString()} shown` : ""}`
          )}
        </span>
      </Dock>
    </div>
  );
}

const HUES = ["#a78bfa", "#5eead4", "#fbbf24", "#f472b6", "#60a5fa", "#a3e635"];

/** The numbers you selected, as a picture: words beside or above them are their names. */
function Chart({ book, at, rows, c1, c2, kind, close }: { book: Book; at: number; rows: number[]; c1: number; c2: number; kind: "bars" | "line"; close: () => void }) {
  const [on, setOn] = useState<number | null>(null);
  const value = (r: number, c: number) => {
    const v = book.value(at, r, c);
    const n = typeof v === "string" && v.trim() ? Number(v.replace(/[,%\s]/g, "")) : v;
    return typeof n === "number" && !Number.isNaN(n) ? n : null;
  };
  let cols = Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i);
  const isNum = (c: number) => rows.filter((r) => value(r, c) !== null).length > rows.length / 2;
  const names = cols.length > 1 && !isNum(cols[0]) ? cols[0] : c1 > 0 && !isNum(c1 - 1) ? c1 - 1 : null;
  cols = cols.filter((c) => c !== names && isNum(c)).slice(0, HUES.length);
  const head = rows.length > 1 && cols.length > 0 && cols.every((c) => value(rows[0], c) === null) ? rows[0] : rows[0] > 0 && cols.every((c) => value(rows[0] - 1, c) === null && book.text(at, rows[0] - 1, c)) ? rows[0] - 1 : null;
  const body = rows.filter((r) => r !== head && cols.some((c) => value(r, c) !== null));
  const all = body.flatMap((r) => cols.map((c) => value(r, c) ?? 0));
  const [lo, hi] = [Math.min(0, ...all), Math.max(0, ...all)];
  const [W, H] = [560, 210];
  const y = (v: number) => H - 8 - ((v - lo) / (hi - lo || 1)) * (H - 20);
  const step = W / Math.max(1, body.length);
  const label = (r: number) => (names === null ? `Row ${r + 1}` : book.text(at, r, names));
  return (
    <div className="chart no-slide" onPointerLeave={() => setOn(null)}>
      <header>
        {cols.map((c, i) => (
          <span key={c}>
            <i style={{ background: HUES[i] }} />
            {head !== null ? book.text(at, head, c) : `Column ${colName(c)}`}
          </span>
        ))}
        <button title="Close" onClick={close}>
          <X size={13} />
        </button>
      </header>
      {!body.length ? (
        <p>Select some numbers (drag over them) to see them here.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.25)" vectorEffect="non-scaling-stroke" />
          {kind === "bars"
            ? body.map((r, i) =>
                cols.map((c, n) => {
                  const v = value(r, c) ?? 0;
                  const w = (step * 0.76) / cols.length;
                  return <rect key={`${r}.${c}`} x={i * step + step * 0.12 + n * w} y={Math.min(y(v), y(0))} width={Math.max(0.6, w - 0.6)} height={Math.abs(y(v) - y(0))} fill={HUES[n]} opacity={on === null || on === i ? 1 : 0.4} rx={Math.min(2, w / 4)} />;
                }),
              )
            : cols.map((c, n) => <polyline key={c} points={body.map((r, i) => `${(i + 0.5) * step},${y(value(r, c) ?? 0)}`).join(" ")} fill="none" stroke={HUES[n]} strokeWidth={2.2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          {body.map((r, i) => (
            <rect key={r} x={i * step} y={0} width={step} height={H} fill="transparent" onPointerEnter={() => setOn(i)} />
          ))}
        </svg>
      )}
      <footer>
        {on !== null && body[on] !== undefined ? (
          <>
            <b>{label(body[on])}</b> {cols.map((c) => book.text(at, body[on], c)).join(" · ")}
          </>
        ) : body.length ? (
          `${label(body[0])} – ${label(body[body.length - 1])}`
        ) : null}
      </footer>
    </div>
  );
}
