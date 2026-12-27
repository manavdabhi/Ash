// A table that's open: cells, what you changed, and how it's written back.
// An .xlsx is only patched where you changed it, so charts, colours, rules and
// everything Ash doesn't show stay in the file.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import type { PlainSheet } from "@/bindings/PlainSheet";
import { BUILT_IN, isDate, show } from "./format";
import { colOf, evaluate, Fault, nameOf, Unknown, type Value } from "./formula";

export interface Style {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  fill?: string;
  align?: string;
  wrap?: boolean;
  format?: string;
}
export interface Cell {
  v: Value;
  f?: string;
  s?: number;
}

const W = 16384;
const at = (r: number, c: number) => r * W + c;

export class Sheet {
  cells = new Map<number, Cell>();
  /** What the file had, for what you changed. */
  changed = new Set<number>();
  rows = 0;
  cols = 0;
  widths = new Map<number, number>();
  merges: { r1: number; c1: number; r2: number; c2: number }[] = [];
  frozen = { r: 0, c: 0 };
  hidden = false;
  path = "";
  constructor(public name: string) {}
  get(r: number, c: number) {
    return this.cells.get(at(r, c));
  }
  put(r: number, c: number, cell: Cell | null) {
    if (cell) this.cells.set(at(r, c), cell);
    else this.cells.delete(at(r, c));
    if (cell && (cell.v !== null || cell.f)) {
      this.rows = Math.max(this.rows, r + 1);
      this.cols = Math.max(this.cols, c + 1);
    }
  }
}

interface Step {
  sheet: number;
  was: [number, Cell | undefined][];
  is: [number, Cell | undefined][];
}

export class Book {
  sheets: Sheet[] = [];
  styles: Style[] = [];
  version = 0;
  private memo = new Map<string, { v: Value; touched: boolean }>();
  private busy = new Set<string>();
  private back: Step[] = [];
  private on: Step[] = [];

  style = (c: Cell | undefined): Style => (c?.s !== undefined ? (this.styles[c.s] ?? {}) : {});
  /** What a cell comes to now. */
  value(s: number, r: number, c: number): Value {
    return this.work(s, r, c).v;
  }
  private work(s: number, r: number, c: number): { v: Value; touched: boolean } {
    const sheet = this.sheets[s];
    const cell = sheet.get(r, c);
    const touched = sheet.changed.has(at(r, c));
    if (!cell) return { v: null, touched };
    if (!cell.f || (!this.version && cell.v !== null)) return { v: cell.v, touched };
    const key = `${s}.${r}.${c}`;
    const known = this.memo.get(key);
    if (known) return known;
    if (this.busy.has(key)) throw new Fault("#REF!");
    this.busy.add(key);
    let any = touched || cell.v === null;
    let out: { v: Value; touched: boolean };
    const find = (name: string | null) => (name === null ? s : this.sheets.findIndex((x) => x.name.toLowerCase() === name.toLowerCase()));
    try {
      const v = evaluate(cell.f, {
        get: (name, y, x) => {
          const i = find(name);
          if (i < 0) throw new Unknown(name ?? "");
          const w = this.work(i, y, x);
          any ||= w.touched;
          if (typeof w.v === "string" && /^#(DIV\/0!|N\/A|REF!|VALUE!|NUM!|NAME\?|NULL!)$/.test(w.v)) throw new Fault(w.v);
          return w.v;
        },
        rows: (name) => this.sheets[find(name)]?.rows ?? 0,
      });
      // Nothing it's made of changed: the file knows best.
      out = { v: any ? v : cell.v, touched: any };
    } catch (e) {
      if (e instanceof Fault) out = { v: any ? e.message : cell.v, touched: any };
      else if (e instanceof Unknown) out = { v: cell.v ?? "?", touched: any };
      else throw e;
    } finally {
      this.busy.delete(key);
    }
    this.memo.set(key, out);
    return out;
  }
  text(s: number, r: number, c: number): string {
    const cell = this.sheets[s].get(r, c);
    if (!cell) return "";
    return show(this.value(s, r, c), this.style(cell).format);
  }
  /** As you'd type it. */
  typed(s: number, r: number, c: number): string {
    const cell = this.sheets[s].get(r, c);
    if (!cell) return "";
    if (cell.f) return `=${cell.f}`;
    const f = this.style(cell).format;
    if (typeof cell.v === "number" && f && isDate(f)) return show(cell.v, f);
    if (typeof cell.v === "number" && f?.includes("%")) return `${Number((cell.v * 100).toPrecision(12))}%`;
    return cell.v === null ? "" : typeof cell.v === "boolean" ? (cell.v ? "TRUE" : "FALSE") : String(cell.v);
  }

  /** What you typed → a cell. */
  understand(text: string, old: Cell | undefined): Cell | null {
    const s = old?.s;
    const t = text.trim();
    if (!t) return s === undefined ? null : { v: null, s };
    if (t.startsWith("=") && t.length > 1) return { v: null, f: t.slice(1), s };
    const format = this.style(old).format;
    if (format === "@") return { v: text, s };
    if (/^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?%?$/.test(t) && /\d/.test(t) && !/^[-+]?0\d/.test(t) && t.replace(/\D/g, "").length < 16) {
      const n = Number(t.replace(/[,%]/g, ""));
      return { v: t.endsWith("%") ? n / 100 : n, s };
    }
    if (format && isDate(format) && old) {
      const d = readDate(t, /^\W*m/i.test(format) && !/^\W*mmm/i.test(format));
      if (d !== null) return { v: d, s };
    }
    if (/^(true|false)$/i.test(t)) return { v: /^t/i.test(t), s };
    return { v: text.replace(/^'(?=[=\d+-])/, ""), s };
  }

  change(s: number, list: { r: number; c: number; cell: Cell | null }[]) {
    const sheet = this.sheets[s];
    const step: Step = { sheet: s, was: [], is: [] };
    for (const { r, c, cell } of list) {
      step.was.push([at(r, c), sheet.get(r, c)]);
      step.is.push([at(r, c), cell ?? undefined]);
    }
    if (!step.is.length) return;
    this.back.push(step);
    this.on = [];
    this.apply(step.sheet, step.is);
  }
  private apply(s: number, list: Step["is"]) {
    const sheet = this.sheets[s];
    for (const [k, cell] of list) {
      sheet.put(Math.floor(k / W), k % W, cell ?? null);
      sheet.changed.add(k);
    }
    this.version++;
    this.memo.clear();
  }
  undo(redo = false): number | null {
    const [a, b] = redo ? [this.on, this.back] : [this.back, this.on];
    const step = a.pop();
    if (!step) return null;
    b.push(step);
    this.apply(step.sheet, redo ? step.is : step.was);
    return step.sheet;
  }
  get canUndo() {
    return this.back.length > 0;
  }
  get canRedo() {
    return this.on.length > 0;
  }
  save?: () => Uint8Array;
}

/** 3/11/2026, 2026-11-03, 3 Nov 2026 → the table's own number for it. */
function readDate(t: string, monthFirst: boolean): number | null {
  let y: number, m: number, d: number;
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  const own = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t);
  const word = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{2,4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (own) [d, m, y] = monthFirst ? [Number(own[2]), Number(own[1]), Number(own[3])] : [Number(own[1]), Number(own[2]), Number(own[3])];
  else if (word) [d, m, y] = [Number(word[1]), "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(word[2].toLowerCase()) / 3 + 1, Number(word[3])];
  else return null;
  if (y < 100) y += 2000;
  const u = new Date(Date.UTC(y, m - 1, d));
  if (u.getUTCMonth() !== m - 1 || u.getUTCDate() !== d) return null;
  return (u.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
}

// ───────────── .xlsx ─────────────

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const parse = (s: string) => new DOMParser().parseFromString(s, "application/xml");
const kids = (e: Element | null | undefined, name: string) => (e ? [...e.children].filter((x) => x.localName === name) : []);
const kid = (e: Element | null | undefined, name: string) => kids(e, name)[0];
const on = (e: Element | undefined) => !!e && e.getAttribute("val") !== "0" && e.getAttribute("val") !== "false";

const THEME = ["#ffffff", "#000000", "#e7e6e6", "#44546a", "#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#5b9bd5", "#70ad47", "#0563c1", "#954f72"];
const INDEXED = "000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 800000 008000 000080 808000 800080 008080 c0c0c0 808080 9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff 000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(" ");

function tinted(hex: string, tint: number): string {
  if (!tint) return hex;
  const to = tint < 0 ? 0 : 255;
  const k = Math.abs(tint);
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + to * k).toString(16).padStart(2, "0")).join("")}`;
}

export function readXlsx(bytes: Uint8Array): Book {
  const files = unzipSync(bytes);
  const xml = (p: string) => (files[p] ? parse(strFromU8(files[p])) : null);
  const book = new Book();
  const wb = xml("xl/workbook.xml");
  if (!wb) throw new Error("There's no table in this file (or it has a password).");
  const rels = new Map([...(xml("xl/_rels/workbook.xml.rels")?.documentElement.children ?? [])].map((r) => [r.getAttribute("Id"), r.getAttribute("Target")!.replace(/^\/xl\//, "").replace(/^\.\//, "")]));

  // Words are kept once and pointed at.
  const words = [...(xml("xl/sharedStrings.xml")?.documentElement.children ?? [])].map((si) => {
    const direct = kid(si, "t");
    return direct ? (direct.textContent ?? "") : kids(si, "r").map((r) => kid(r, "t")?.textContent ?? "").join("");
  });

  const themeXml = [...(xml("xl/theme/theme1.xml")?.getElementsByTagNameNS("*", "clrScheme")[0]?.children ?? [])].map((c) => `#${c.firstElementChild?.getAttribute("lastClr") ?? c.firstElementChild?.getAttribute("val") ?? "000000"}`);
  // Light and dark change places in how they're counted.
  const theme = themeXml.length >= 12 ? [themeXml[1], themeXml[0], themeXml[3], themeXml[2], ...themeXml.slice(4)] : THEME;
  const color = (e: Element | undefined): string | undefined => {
    if (!e) return;
    const rgb = e.getAttribute("rgb");
    const tint = Number(e.getAttribute("tint") ?? 0);
    if (rgb) return tinted(`#${rgb.slice(-6).toLowerCase()}`, tint);
    if (e.hasAttribute("theme")) return tinted(theme[Number(e.getAttribute("theme"))] ?? "#000000", tint);
    const i = Number(e.getAttribute("indexed") ?? 64);
    return INDEXED[i] ? `#${INDEXED[i]}` : undefined;
  };
  const st = xml("xl/styles.xml")?.documentElement;
  const formats = new Map(kids(kid(st, "numFmts"), "numFmt").map((n) => [Number(n.getAttribute("numFmtId")), n.getAttribute("formatCode") ?? ""]));
  const fonts = kids(kid(st, "fonts"), "font").map((f) => ({ bold: on(kid(f, "b")), italic: on(kid(f, "i")), color: color(kid(f, "color")) }));
  const fills = kids(kid(st, "fills"), "fill").map((f) => {
    const p = kid(f, "patternFill");
    return p?.getAttribute("patternType") === "solid" ? color(kid(p, "fgColor")) : undefined;
  });
  book.styles = kids(kid(st, "cellXfs"), "xf").map((x) => {
    const id = Number(x.getAttribute("numFmtId") ?? 0);
    const a = kid(x, "alignment");
    return { ...fonts[Number(x.getAttribute("fontId") ?? 0)], fill: fills[Number(x.getAttribute("fillId") ?? 0)], align: a?.getAttribute("horizontal") ?? undefined, wrap: a?.getAttribute("wrapText") === "1", format: formats.get(id) ?? BUILT_IN[id] };
  });

  for (const s of kids(kid(wb.documentElement, "sheets"), "sheet")) {
    const target = rels.get([...s.attributes].find((x) => x.localName === "id" && x.prefix)?.value ?? "");
    const path = `xl/${target}`;
    if (!target || !files[path] || !target.includes("worksheet")) continue;
    const sheet = new Sheet(s.getAttribute("name") ?? "Sheet");
    sheet.path = path;
    sheet.hidden = /hidden/i.test(s.getAttribute("state") ?? "");
    const root = parse(strFromU8(files[path])).documentElement;
    const shared = new Map<string, { f: string; r: number; c: number }>();
    let r = -1;
    for (const row of kids(kid(root, "sheetData"), "row")) {
      r = row.hasAttribute("r") ? Number(row.getAttribute("r")) - 1 : r + 1;
      let c = -1;
      for (const e of row.children) {
        const ref = e.getAttribute("r");
        c = ref ? colOf(ref.replace(/\d+/, "")) : c + 1;
        const t = e.getAttribute("t");
        const raw = kid(e, "v")?.textContent || null;
        const fe = kid(e, "f");
        let v: Value = raw;
        if (t === "s") v = words[Number(raw)] ?? "";
        else if (t === "inlineStr") v = [...e.getElementsByTagNameNS("*", "t")].map((x) => x.textContent).join("");
        else if (t === "b") v = raw === "1";
        else if (t !== "str" && t !== "e" && t !== "d" && raw !== null) v = Number(raw);
        let f = fe?.textContent || undefined;
        const si = fe?.getAttribute("si");
        if (fe?.getAttribute("t") === "shared" && si) {
          if (f) shared.set(si, { f, r, c });
          else {
            const m = shared.get(si);
            if (m) f = shift(m.f, r - m.r, c - m.c);
          }
        }
        const sty = e.getAttribute("s");
        const cell: Cell = { v, ...(f ? { f } : {}), ...(sty ? { s: Number(sty) } : {}) };
        if (v !== null || f || sty) sheet.put(r, c, cell);
      }
    }
    for (const col of kids(kid(root, "cols"), "col")) {
      const w = col.getAttribute("hidden") === "1" ? 0 : Number(col.getAttribute("width") ?? 9) * 7.2 + 6;
      for (let c = Number(col.getAttribute("min")) - 1; c < Math.min(Number(col.getAttribute("max")), 400); c++) sheet.widths.set(c, Math.min(520, w));
    }
    for (const m of kids(kid(root, "mergeCells"), "mergeCell")) {
      const x = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(m.getAttribute("ref") ?? "");
      if (x) sheet.merges.push({ r1: Number(x[2]) - 1, c1: colOf(x[1]), r2: Number(x[4]) - 1, c2: colOf(x[3]) });
    }
    const pane = kid(kid(kid(root, "sheetViews"), "sheetView"), "pane");
    if (pane?.getAttribute("state")?.startsWith("frozen")) sheet.frozen = { r: Math.min(6, Number(pane.getAttribute("ySplit") ?? 0)), c: Math.min(4, Number(pane.getAttribute("xSplit") ?? 0)) };
    book.sheets.push(sheet);
  }
  if (!book.sheets.length) throw new Error("There's no table in this file.");
  book.save = () => patch(book, files);
  return book;
}

/** A formula copied to another cell: what isn't pinned with $ moves along. */
export function shift(f: string, dr: number, dc: number): string {
  return f.replace(/"[^"]*"|'[^']*'!|(\$?)([A-Za-z]{1,3})(\$?)(\d+)(?![\w(])/g, (all, pc, col, pr, row, offset: number) => {
    if (col === undefined || /[\w.]/.test(f[offset - 1] ?? "")) return all;
    const c = pc ? col : nameOf(0, Math.max(0, colOf(col) + dc)).slice(0, -1);
    return `${pc}${c}${pr}${pr ? row : Math.max(1, Number(row) + dr)}`;
  });
}

function patch(book: Book, files: Record<string, Uint8Array>): Uint8Array {
  const out = { ...files };
  let any = false;
  book.sheets.forEach((sheet, s) => {
    const formulas = book.version ? [...sheet.cells].filter(([, c]) => c.f).map(([k]) => k) : [];
    const list = [...new Set([...sheet.changed, ...formulas])];
    if (!list.length) return;
    const doc = parse(strFromU8(files[sheet.path]));
    const data = kid(doc.documentElement, "sheetData");
    if (!data) return;
    const make = (n: string) => doc.createElementNS(MAIN, n);
    const rows = new Map(kids(data, "row").map((r, i) => [r.hasAttribute("r") ? Number(r.getAttribute("r")) - 1 : i, r]));
    const known = new Map<Element, Map<number, Element>>();
    const cellsOf = (row: Element) => {
      let m = known.get(row);
      if (!m) {
        let c = -1;
        m = new Map([...row.children].map((e) => [(c = e.hasAttribute("r") ? colOf(e.getAttribute("r")!.replace(/\d+/, "")) : c + 1), e]));
        known.set(row, m);
      }
      return m;
    };
    for (const k of list.sort((a, b) => a - b)) {
      const [r, c] = [Math.floor(k / W), k % W];
      const cell = sheet.cells.get(k);
      const mine = sheet.changed.has(k);
      let row = rows.get(r);
      let e = row && cellsOf(row).get(c);
      if (!mine) {
        // A formula whose number changed because of you.
        if (!e || !cell) continue;
        const v = book.value(s, r, c);
        if (v === cell.v || v === null || v === "?") continue;
        kid(e, "v")?.remove();
        e.removeAttribute("t");
        if (typeof v === "string") e.setAttribute("t", v.startsWith("#") ? "e" : "str");
        else if (typeof v === "boolean") e.setAttribute("t", "b");
        e.append(Object.assign(make("v"), { textContent: typeof v === "boolean" ? (v ? "1" : "0") : String(v) }));
        any = true;
        continue;
      }
      any = true;
      if (!cell) {
        e?.remove();
        continue;
      }
      if (!row) {
        row = make("row");
        row.setAttribute("r", String(r + 1));
        const after = [...rows].filter(([n]) => n > r).sort(([a], [b]) => a - b)[0]?.[1];
        data.insertBefore(row, after ?? null);
        rows.set(r, row);
      }
      row.removeAttribute("spans");
      const mates = cellsOf(row);
      if (!e) {
        e = make("c");
        e.setAttribute("r", nameOf(r, c));
        const after = [...mates].filter(([n]) => n > c).sort(([a], [b]) => a - b)[0]?.[1];
        row.insertBefore(e, after ?? null);
        mates.set(c, e);
      }
      // The first cell of a shared formula holds it for the others: give each its own.
      const old = kid(e, "f");
      if (old?.getAttribute("t") === "shared" && old.textContent) unshare(sheet, data, old.getAttribute("si")!, make);
      for (const x of [...e.children]) x.remove();
      e.removeAttribute("t");
      if (cell.s !== undefined) e.setAttribute("s", String(cell.s));
      const v = cell.f ? book.value(s, r, c) : cell.v;
      if (cell.f) e.append(Object.assign(make("f"), { textContent: cell.f }));
      if (v === null || v === "?") continue;
      if (typeof v === "string" && !cell.f) {
        e.setAttribute("t", "inlineStr");
        const t = make("t");
        t.textContent = v;
        t.setAttribute("xml:space", "preserve");
        const is = make("is");
        is.append(t);
        e.append(is);
      } else {
        if (typeof v === "string") e.setAttribute("t", v.startsWith("#") ? "e" : "str");
        if (typeof v === "boolean") e.setAttribute("t", "b");
        e.append(Object.assign(make("v"), { textContent: typeof v === "boolean" ? (v ? "1" : "0") : String(v) }));
      }
    }
    const dim = kid(doc.documentElement, "dimension");
    dim?.setAttribute("ref", `A1:${nameOf(Math.max(0, sheet.rows - 1), Math.max(0, sheet.cols - 1))}`);
    out[sheet.path] = strToU8(new XMLSerializer().serializeToString(doc));
  });
  if (any) {
    // Excel works everything out anew when it opens it.
    delete out["xl/calcChain.xml"];
    for (const [p, re] of [
      ["[Content_Types].xml", /<Override[^>]*calcChain[^>]*\/>/g],
      ["xl/_rels/workbook.xml.rels", /<Relationship [^>]*calcChain[^>]*\/>/g],
    ] as const)
      if (out[p]) out[p] = strToU8(strFromU8(out[p]).replace(re, ""));
    const wb = parse(strFromU8(out["xl/workbook.xml"]));
    let calc = kid(wb.documentElement, "calcPr");
    if (!calc) {
      calc = wb.createElementNS(MAIN, "calcPr");
      const before = [...wb.documentElement.children].find((x) => ["oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst"].includes(x.localName));
      wb.documentElement.insertBefore(calc, before ?? null);
    }
    calc.setAttribute("fullCalcOnLoad", "1");
    out["xl/workbook.xml"] = strToU8(new XMLSerializer().serializeToString(wb));
  }
  return zipSync(out, { level: 6 });
}

function unshare(sheet: Sheet, data: Element, si: string, make: (n: string) => Element) {
  for (const f of [...data.getElementsByTagNameNS(MAIN, "f")]) {
    if (f.getAttribute("t") !== "shared" || f.getAttribute("si") !== si) continue;
    const ref = /^([A-Z]+)(\d+)$/.exec(f.parentElement!.getAttribute("r") ?? "");
    const mine = ref && sheet.get(Number(ref[2]) - 1, colOf(ref[1]));
    f.replaceWith(Object.assign(make("f"), { textContent: mine?.f ?? f.textContent }));
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\0-\x08\x0b\x0c\x0e-\x1f]/g, "");

/** A new .xlsx with what's in the cells. */
export function writeXlsx(book: Book): Uint8Array {
  const NS = 'xmlns="http://schemas.openxmlformats.org/';
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const names = book.sheets.map((s, i) => esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || `Sheet${i + 1}`));
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`${head}<Types ${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`${head}<Relationships ${NS}package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`${head}<workbook ${NS}spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`${head}<Relationships ${NS}package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`),
  };
  book.sheets.forEach((sheet, s) => {
    let rows = "";
    for (let r = 0; r < sheet.rows; r++) {
      let cells = "";
      for (let c = 0; c < sheet.cols; c++) {
        const cell = sheet.get(r, c);
        if (!cell || (cell.v === null && !cell.f)) continue;
        const v = book.value(s, r, c);
        const f = cell.f ? `<f>${esc(cell.f)}</f>` : "";
        const n = nameOf(r, c);
        if (typeof v === "number") cells += `<c r="${n}">${f}<v>${v}</v></c>`;
        else if (typeof v === "boolean") cells += `<c r="${n}" t="b">${f}<v>${v ? 1 : 0}</v></c>`;
        else if (f) cells += `<c r="${n}" t="str">${f}<v>${esc(v ?? "")}</v></c>`;
        else cells += `<c r="${n}" t="inlineStr"><is><t xml:space="preserve">${esc(v ?? "")}</t></is></c>`;
      }
      if (cells) rows += `<row r="${r + 1}">${cells}</row>`;
    }
    files[`xl/worksheets/sheet${s + 1}.xml`] = strToU8(`${head}<worksheet ${NS}spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`);
  });
  return zipSync(files, { level: 6 });
}

// ───────────── .csv and old ones ─────────────

export interface CsvLook {
  sep: string;
  /** Every field was in quotes. */
  quoted: boolean;
  last: boolean;
}

export function readCsv(text: string, name: string, tab = false): { book: Book; look: CsvLook } {
  const first = text.slice(0, 20_000).split("\n").slice(0, 10).join("\n");
  const sep = tab ? "\t" : [",", ";", "\t", "|"].map((s) => [s, first.replace(/"[^"]*"/g, "").split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const book = new Book();
  const sheet = new Sheet(name);
  let [r, c, i] = [0, 0, 0];
  let quoted = 0;
  let fields = 0;
  while (i < text.length) {
    let v = "";
    if (text[i] === '"') {
      quoted++;
      for (i++; i < text.length; i++) {
        if (text[i] === '"') {
          if (text[i + 1] !== '"') break;
          i++;
        }
        v += text[i];
      }
      i++;
    }
    const start = i;
    while (i < text.length && text[i] !== sep && text[i] !== "\n") i++;
    v += text.slice(start, i);
    fields++;
    if (v !== "") sheet.put(r, c, { v });
    if (text[i] === sep) c++;
    else {
      r++;
      c = 0;
    }
    i++;
  }
  // Numbers count as numbers, but are kept as they're written.
  book.styles = [{}, { align: "right" }];
  for (const cell of sheet.cells.values()) if (/^-?\d+(\.\d+)?$/.test(cell.v as string)) cell.s = 1;
  book.sheets = [sheet];
  return { book, look: { sep, quoted: fields > 0 && quoted > fields * 0.9, last: text.endsWith("\n") } };
}

export function writeCsv(book: Book, look: CsvLook, s = 0): string {
  const sheet = book.sheets[s];
  const field = (t: string) => (look.quoted || t.includes(look.sep) || /["\n\r]|^\s|\s$/.test(t) ? `"${t.replaceAll('"', '""')}"` : t);
  const lines: string[] = [];
  for (let r = 0; r < sheet.rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < sheet.cols; c++) row.push(field(book.text(s, r, c)));
    lines.push(row.join(look.sep));
  }
  return lines.join("\n") + (look.last ? "\n" : "");
}

export function fromPlain(sheets: PlainSheet[]): Book {
  const book = new Book();
  book.sheets = sheets.map((p) => {
    const s = new Sheet(p.name);
    p.rows.forEach((row, r) => row.forEach((v, c) => v !== null && s.put(r, c, { v })));
    return s;
  });
  if (!book.sheets.length) throw new Error("There's no table in this file.");
  return book;
}
