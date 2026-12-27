// A Word document that can be written in. The page is drawn from a copy of the
// document in which every piece of text carries its number, so what you type
// goes back to the very piece it belongs to: styles, tables, pictures and
// everything Ash doesn't know stay as they are.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const MARK = "\u2063";
const MARKED = /\u2063([pt])(\d+)\u2063/;
const PART = "word/document.xml";

const w = (e: Element, name: string) => [...e.getElementsByTagNameNS(W, name)];
const kid = (e: Element, name: string) => [...e.children].find((x) => x.localName === name && x.namespaceURI === W);
const up = (e: Element | null, name: string): Element | null => {
  while (e && !(e.localName === name && e.namespaceURI === W)) e = e.parentElement;
  return e;
};

export type Look = "b" | "i" | "u";
/** Where the caret or a selection is: piece of text and place in it. */
export interface Spot {
  t: Element;
  at: number;
}

export class Paper {
  xml: Document;
  private files: Record<string, Uint8Array>;
  private back: string[] = [];
  private on: string[] = [];
  private lastTyped = 0;
  /** Which piece a letter on the page belongs to. */
  private node = new Map<Node, Element>();
  private para = new WeakMap<Element, Element>();
  private has = new WeakMap<Element, Element[]>();

  constructor(bytes: Uint8Array) {
    this.files = unzipSync(bytes);
    if (!this.files[PART]) throw new Error("There's no document in this file (or it has a password).");
    this.xml = new DOMParser().parseFromString(strFromU8(this.files[PART]), "application/xml");
    if (this.xml.getElementsByTagName("parsererror").length) throw new Error("This document is damaged.");
  }

  // ───── on the page ─────

  async draw(into: HTMLElement) {
    const copy = this.xml.cloneNode(true) as Document;
    const [ps, ts] = [w(this.xml.documentElement, "p"), w(this.xml.documentElement, "t")];
    const make = (tag: string, id: number) => {
      const t = copy.createElementNS(W, "w:t");
      t.textContent = `${MARK}${tag}${id}${MARK}`;
      return t;
    };
    w(copy.documentElement, "t").forEach((t, i) => (t.textContent = `${MARK}t${i}${MARK}${t.textContent}`));
    w(copy.documentElement, "p").forEach((p, i) => {
      const r = copy.createElementNS(W, "w:r");
      r.append(make("p", i));
      p.insertBefore(r, kid(p, "pPr")?.nextSibling ?? p.firstChild);
    });
    const files = { ...this.files, [PART]: strToU8(new XMLSerializer().serializeToString(copy)) };
    const { renderAsync } = await import("docx-preview");
    const styles = document.createElement("div");
    const body = document.createElement("div");
    await renderAsync(new Blob([zipSync(files, { level: 0 }) as BlobPart]), body, styles, { className: "docx", inWrapper: true, ignoreLastRenderedPageBreak: false, useBase64URL: true, renderComments: false });

    // Bullets of Symbol and Wingdings are letters of those fonts only.
    const sign: Record<string, string> = { "\uf0a7": "▪", "\uf0d8": "➢", "\uf0fc": "✓", "\uf071": "❑", "\uf076": "❖", "\uf0e0": "→" };
    for (const s of [...styles.querySelectorAll("style"), ...body.querySelectorAll("style")]) s.textContent = s.textContent!.replace(/[\uf000-\uf0ff]/g, (c) => sign[c] ?? "•");

    this.node.clear();
    const walk = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const gone: Element[] = [];
    for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
      const m = MARKED.exec(n.data);
      if (!m) continue;
      n.data = n.data.replace(MARKED, "");
      const p = n.parentElement!.closest("p");
      if (m[1] === "p") {
        if (p && ps[Number(m[2])]) this.para.set(p, ps[Number(m[2])]);
        gone.push(n.parentElement!);
        continue;
      }
      const t = ts[Number(m[2])];
      this.node.set(n, t);
      if (!p) continue;
      if (!this.para.has(p)) this.para.set(p, up(t, "p")!);
      this.has.set(p, [...(this.has.get(p) ?? []), t]);
    }
    for (const g of gone) if (!g.textContent && g.tagName !== "P") g.remove();
    this.bands(body);
    this.close(body);
    into.replaceChildren(styles, body);
  }

  /** Table styles look for these names; most files leave it to the reader to count. */
  private bands(body: HTMLElement) {
    for (const t of body.querySelectorAll<HTMLTableElement>('table[class*="docx_"]')) {
      const has = (c: string) => t.classList.contains(c);
      const rows = [...t.rows];
      rows.forEach((r, i) => {
        if (!/-row/.test(r.className)) {
          if (has("first-row") && !i) r.classList.add("first-row");
          else if (has("last-row") && i === rows.length - 1) r.classList.add("last-row");
          else if (!has("no-hband")) r.classList.add((i - (has("first-row") ? 1 : 0)) % 2 ? "even-row" : "odd-row");
        }
        const cells = [...r.cells];
        cells.forEach((c, j) => {
          if (/-col/.test(c.className)) return;
          if (has("first-col") && !j) c.classList.add("first-col");
          else if (has("last-col") && j === cells.length - 1) c.classList.add("last-col");
          else if (!has("no-vband")) c.classList.add((j - (has("first-col") ? 1 : 0)) % 2 ? "even-col" : "odd-col");
        });
      });
    }
  }

  /** Lists and the like: no gap between two paragraphs of the same style. */
  private close(body: HTMLElement) {
    const file = this.files["word/styles.xml"];
    if (!file) return;
    const all = new Map(w(new DOMParser().parseFromString(strFromU8(file), "text/xml").documentElement, "style").map((e) => [e.getAttributeNS(W, "styleId") ?? "", e]));
    const known = new Map<string, boolean>();
    const tight = (id: string, deep = 0): boolean => {
      const e = all.get(id);
      if (!e || deep > 12) return false;
      const c = w(e, "contextualSpacing")[0];
      if (c) return !/^(0|false|off)$/.test(c.getAttributeNS(W, "val") ?? "");
      return tight(kid(e, "basedOn")?.getAttributeNS(W, "val") ?? "", deep + 1);
    };
    const of = (p: Element | null) => {
      const pr = p && this.para.get(p) && kid(this.para.get(p)!, "pPr");
      return (pr && kid(pr, "pStyle")?.getAttributeNS(W, "val")) || "";
    };
    for (const p of body.querySelectorAll<HTMLElement>("p")) {
      const id = of(p);
      if (!id) continue;
      if (!known.has(id)) known.set(id, tight(id));
      if (!known.get(id)) continue;
      if (of(p.nextElementSibling) === id) p.style.marginBottom = "0";
      if (of(p.previousElementSibling) === id) p.style.marginTop = "0";
    }
  }

  mine = (p: Element) => this.para.has(p);
  private texts(p: Element): Text[] {
    const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    const out: Text[] = [];
    while (walk.nextNode()) out.push(walk.currentNode as Text);
    return out;
  }

  /** What stands in this paragraph on the page goes into the document. */
  typed(p: Element) {
    const wp = this.para.get(p);
    if (!wp) return;
    const mine = this.has.get(p) ?? [];
    const now = new Map<Element, string>(mine.map((t) => [t, ""]));
    let last: Element | null = null;
    let early = "";
    for (const n of this.texts(p)) {
      const t: Element | null = this.node.get(n) ?? null;
      if (t && now.has(t) && t !== last) {
        now.set(t, early + now.get(t)! + n.data);
        early = "";
        last = t;
      } else if (last) now.set(last, now.get(last)! + n.data);
      else early += n.data;
      if (last) this.node.set(n, last);
    }
    if (early || (!mine.length && this.texts(p).length)) {
      // It was empty until now.
      const r = this.el("r");
      const look = kid(wp, "pPr") && kid(kid(wp, "pPr")!, "rPr");
      if (look) {
        const copy = this.el("rPr");
        for (const c of look.children) if (!["ins", "del", "moveFrom", "moveTo", "rPrChange"].includes(c.localName)) copy.append(c.cloneNode(true));
        r.append(copy);
      }
      const t = this.el("t");
      r.append(t);
      wp.append(r);
      now.set(t, early);
      this.has.set(p, [...mine, t]);
      for (const n of this.texts(p)) this.node.set(n, t);
    }
    for (const [t, s] of now) this.write(t, s);
  }
  private el = (n: string) => this.xml.createElementNS(W, `w:${n}`);
  private write(t: Element, s: string) {
    const clean = s.replace(/\u00a0/g, " ").replace(/[\0-\x08\x0b\x0c\x0e-\x1f\n]/g, "");
    if (t.textContent === clean) return;
    t.textContent = clean;
    t.setAttribute("xml:space", "preserve");
  }

  /** Enter: the paragraph becomes two. The new one on the page comes back. */
  split(p: HTMLElement, node: Node, at: number): HTMLElement | null {
    const wp = this.para.get(p);
    if (!wp) return null;
    this.step();
    this.typed(p);
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(p, p.childNodes.length);
    const cutText = node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
    const inside = cutText && this.node.get(cutText);
    const before = this.texts(p);
    const rest = range.extractContents();
    const p2 = p.cloneNode(false) as HTMLElement;
    p2.removeAttribute("id");
    p2.append(rest);
    p.after(p2);

    const wp2 = wp.cloneNode(true) as Element;
    for (const a of [...wp2.attributes]) if (/paraId|textId/.test(a.localName)) wp2.removeAttributeNode(a);
    wp.after(wp2);
    const sect = kid(wp, "pPr") && kid(kid(wp, "pPr")!, "sectPr");
    sect?.remove();
    const [ts, ts2] = [w(wp, "t"), w(wp2, "t")];
    // The last piece that stays above.
    let edge = inside ? ts.indexOf(inside) : -1;
    if (!inside) for (const n of before) if (p.contains(n) && this.node.has(n)) edge = Math.max(edge, ts.indexOf(this.node.get(n)!));
    const top = (root: Element, t: Element | undefined) => {
      while (t && t.parentElement !== root) t = t.parentElement ?? undefined;
      return t;
    };
    const drop = (list: Element[]) => list.forEach((x) => x.localName !== "pPr" && x.remove());
    const [kids, kids2] = [[...wp.children], [...wp2.children]];
    const [e1, e2] = [top(wp, ts[edge]), top(wp2, ts2[edge])];
    if (edge < 0) drop(kids);
    else drop(kids.slice(kids.indexOf(e1!) + 1));
    if (edge >= 0) drop(kids2.slice(0, kids2.indexOf(e2!)));
    ts.forEach((t, i) => i > edge && wp.contains(t) && this.write(t, ""));
    ts2.forEach((t, i) => i < edge && wp2.contains(t) && this.write(t, ""));

    // The letters below belong to the copy's pieces.
    let first = true;
    for (const n of this.texts(p2)) {
      const t = this.node.get(n);
      const i = t ? ts.indexOf(t) : first && inside ? edge : -1;
      if (i >= 0) this.node.set(n, ts2[i]);
      first = false;
    }
    this.para.set(p2, wp2);
    const mine = this.has.get(p) ?? [];
    this.has.set(p2, mine.map((t) => ts2[ts.indexOf(t)]).filter((t) => t && wp2.contains(t)));
    this.has.set(p, mine.filter((t) => wp.contains(t)));
    this.typed(p);
    this.typed(p2);
    return p2;
  }

  /** Backspace at the start: joined to the one above. Where they meet comes back. */
  join(p: HTMLElement): { p: HTMLElement; node: Node; at: number } | null {
    const above = p.previousElementSibling as HTMLElement | null;
    const [wp, to] = [this.para.get(p), above && this.para.get(above)];
    if (!wp || !to || above!.tagName !== "P" || wp.parentElement !== to.parentElement) return null;
    this.step();
    this.typed(p);
    this.typed(above!);
    const texts = this.texts(above!);
    const last = texts[texts.length - 1];
    const spot = { p: above!, node: (last ?? above!) as Node, at: last ? last.length : 0 };
    for (const c of [...wp.children]) if (c.localName !== "pPr") to.append(c);
    const sect = kid(wp, "pPr") && kid(kid(wp, "pPr")!, "sectPr");
    if (sect) {
      let pr = kid(to, "pPr");
      if (!pr) to.prepend((pr = this.el("pPr")));
      pr.append(sect);
    }
    wp.remove();
    above!.append(...p.childNodes);
    this.has.set(above!, [...(this.has.get(above!) ?? []), ...(this.has.get(p) ?? [])]);
    p.remove();
    return spot;
  }

  // ───── how letters look ─────

  spot(node: Node, at: number): Spot | null {
    const t = this.node.get(node);
    if (!t) return null;
    // More than one node can make up a piece.
    let n = at;
    for (const x of this.texts(node.parentElement!.closest("p") ?? node.parentElement!)) {
      if (x === node) break;
      if (this.node.get(x) === t) n += x.length;
    }
    return { t, at: n };
  }
  find(s: Spot): { node: Node; at: number } | null {
    let n = s.at;
    let last: Text | null = null;
    for (const [x, t] of this.node) {
      if (t !== s.t || !x.isConnected) continue;
      last = x as Text;
      if (n <= last.length) return { node: x, at: n };
      n -= last.length;
    }
    return last && { node: last, at: last.length };
  }
  /** Bold, italic or underlined, from here to there. Draw it again afterwards. */
  look(from: Spot, to: Spot, how: Look): [Spot, Spot] | null {
    const all = w(this.xml.documentElement, "t");
    const [a, b] = [all.indexOf(from.t), all.indexOf(to.t)];
    if (a < 0 || b < 0) return null;
    this.step();
    const runs: Element[] = [];
    let [start, end] = [from, to];
    for (let i = a; i <= b; i++) {
      const t = all[i];
      const s = t.textContent ?? "";
      const [x, y] = [i === a ? from.at : 0, i === b ? to.at : s.length];
      if (x >= y) continue;
      const r = up(t, "r");
      if (!r) continue;
      const mid = this.carve(r, t, x, y);
      runs.push(mid.r);
      if (i === a || !runs.length) start = { t: mid.t, at: 0 };
      if (i === b) end = { t: mid.t, at: y - x };
    }
    if (!runs.length) return null;
    const on = (r: Element) => {
      const e = kid(r, "rPr") && kid(kid(r, "rPr")!, how);
      const v = e?.getAttributeNS(W, "val");
      return !!e && v !== "0" && v !== "false" && v !== "none";
    };
    const off = runs.every(on);
    for (const r of runs) {
      let pr = kid(r, "rPr");
      if (!pr) r.prepend((pr = this.el("rPr")));
      kid(pr, how)?.remove();
      const e = this.el(how);
      if (how === "u") e.setAttributeNS(W, "w:val", off ? "none" : "single");
      else if (off) e.setAttributeNS(W, "w:val", "0");
      // Word wants them in this order.
      const order = ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "caps", "smallCaps", "strike", "dstrike", "outline", "shadow", "emboss", "imprint", "noProof", "snapToGrid", "vanish", "webHidden", "color", "spacing", "w", "kern", "position", "sz", "szCs", "highlight", "u"];
      const n = order.indexOf(how);
      pr.insertBefore(e, [...pr.children].find((c) => order.indexOf(c.localName) > n || order.indexOf(c.localName) < 0) ?? null);
    }
    return [start, end];
  }
  /** Letters x–y of a piece get a run of their own. */
  private carve(r: Element, t: Element, x: number, y: number): { r: Element; t: Element } {
    const s = t.textContent ?? "";
    const others = [...r.children].filter((c) => c !== t && c.localName !== "rPr");
    if (x === 0 && y === s.length && !others.length) return { r, t };
    const bare = (text: string) => {
      const n = r.cloneNode(false) as Element;
      const pr = kid(r, "rPr");
      if (pr) n.append(pr.cloneNode(true));
      const e = this.el("t");
      n.append(e);
      this.write(e, text);
      return { r: n, t: e };
    };
    const mid = bare(s.slice(x, y));
    const after = r.cloneNode(false) as Element;
    const pr = kid(r, "rPr");
    if (pr) after.append(pr.cloneNode(true));
    if (y < s.length) {
      const e = this.el("t");
      after.append(e);
      this.write(e, s.slice(y));
    }
    let past = false;
    for (const c of [...r.children]) {
      if (c === t) past = true;
      else if (past) after.append(c);
    }
    this.write(t, s.slice(0, x));
    r.after(mid.r);
    if ([...after.children].some((c) => c.localName !== "rPr")) mid.r.after(after);
    if (x === 0) t.remove();
    return mid;
  }

  /** Everywhere in the document, also where a word is in several pieces. */
  replace(what: string, by: string): number {
    if (!what) return 0;
    const needle = what.toLowerCase();
    let n = 0;
    for (const p of w(this.xml.documentElement, "p")) {
      const ts = w(p, "t").filter((t) => up(t, "p") === p);
      const all = ts.map((t) => t.textContent ?? "").join("");
      const low = all.toLowerCase();
      if (low.length !== all.length || !low.includes(needle)) continue;
      if (!n) this.step();
      for (let i = low.lastIndexOf(needle); i >= 0; i = i ? low.lastIndexOf(needle, i - 1) : -1) {
        n++;
        let at = 0;
        let first = true;
        const cuts = ts.map((t) => {
          const [a, b] = [at, (at += t.textContent!.length)];
          return [t, Math.max(0, i - a), Math.min(b, i + needle.length) - a, i + needle.length > a && i < b] as const;
        });
        for (const [t, x, y, hit] of cuts) {
          if (!hit) continue;
          const s = t.textContent!;
          this.write(t, s.slice(0, x) + (first ? by : "") + s.slice(y));
          first = false;
        }
        // Overlapping finds ("aa" in "aaa") count once.
        i = Math.max(0, i - needle.length + 1);
      }
    }
    return n;
  }

  // ───── back and forth ─────

  private snap = () => new XMLSerializer().serializeToString(this.xml);
  /** Keep how it was, before something changes. */
  step(typing = false) {
    const now = Date.now();
    const soon = typing && now - this.lastTyped < 1200;
    this.lastTyped = typing ? now : 0;
    if (soon && this.back.length) return;
    this.back.push(this.snap());
    if (this.back.length > 60) this.back.shift();
    this.on = [];
  }
  undo(redo = false): boolean {
    const [a, b] = redo ? [this.on, this.back] : [this.back, this.on];
    const s = a.pop();
    if (!s) return false;
    b.push(this.snap());
    this.xml = new DOMParser().parseFromString(s, "application/xml");
    this.lastTyped = 0;
    return true;
  }
  get canUndo() {
    return this.back.length > 0;
  }
  get canRedo() {
    return this.on.length > 0;
  }

  save(): Uint8Array {
    const out: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(this.files)) out[k] = k === PART ? strToU8(this.whole()) : v;
    return zipSync(out, { level: 6 });
  }
  private whole() {
    const s = this.snap();
    return s.startsWith("<?xml") ? s : `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
  }
  words(): string {
    return w(this.xml.documentElement, "p").map((p) => w(p, "t").map((t) => t.textContent).join("")).join("\n");
  }
}
