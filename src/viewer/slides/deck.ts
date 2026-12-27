// PowerPoint slides, drawn with ordinary elements: text you can change, shapes,
// pictures, tables and simple charts. What's changed is only the text; the rest
// of the file stays as it is.

import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { typeOf } from "../zip";

const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const PX = 9525;
const kid = (e: Element | null | undefined, name: string) => (e ? [...e.children].find((x) => x.localName === name) : undefined);
const kids = (e: Element | null | undefined, name: string) => (e ? [...e.children].filter((x) => x.localName === name) : []);
const deep = (e: Element | Document | null | undefined, name: string) => (e ? [...e.getElementsByTagNameNS("*", name)] : []);
const path = (e: Element | null | undefined, ...names: string[]) => names.reduce<Element | undefined>((x, n) => kid(x, n), e ?? undefined);
const num = (e: Element | null | undefined, a: string, or = 0) => (e?.hasAttribute(a) ? Number(e.getAttribute(a)) : or);

interface Part {
  path: string;
  xml: Element;
  rels: Map<string, { to: string; type: string }>;
}
interface Slide extends Part {
  layout: Part | null;
  master: Part | null;
  theme: Map<string, string>;
  fonts: { major: string; minor: string };
  hidden: boolean;
}
interface Ink {
  size?: number;
  bold?: boolean;
  italic?: boolean;
  under?: boolean;
  color?: string;
  font?: string;
  caps?: boolean;
}

function mix(hex: string, f: (h: number, s: number, l: number) => [number, number, number]): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const l = (hi + lo) / 2;
  const d = hi - lo;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const [H, S, L] = f(h, s, l).map((v, i) => (i ? Math.max(0, Math.min(1, v)) : v));
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const x = c * (1 - Math.abs((H % 2) - 1));
  const m = L - c / 2;
  const t = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(H) % 6];
  return `#${t.map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

export class Deck {
  slides: Slide[] = [];
  w = 960;
  h = 540;
  changed = new Set<string>();
  private files: Record<string, Uint8Array>;
  private urls = new Map<string, string>();
  private parts = new Map<string, Part>();
  private defaults: Element | undefined;

  constructor(bytes: Uint8Array) {
    this.files = unzipSync(bytes);
    const main = this.part("ppt/presentation.xml");
    if (!main) throw new Error("There are no slides in this file (or it has a password).");
    const size = kid(main.xml, "sldSz");
    [this.w, this.h] = [num(size, "cx", 9144000) / PX, num(size, "cy", 5143500) / PX];
    this.defaults = kid(main.xml, "defaultTextStyle");
    for (const s of kids(kid(main.xml, "sldIdLst"), "sldId")) {
      const id = [...s.attributes].find((x) => x.localName === "id" && x.prefix)?.value;
      const p = this.part(main.rels.get(id ?? "")?.to ?? "");
      if (!p) continue;
      const rel = (x: Part | null, t: string) => (x ? this.part([...x.rels.values()].find((r) => r.type.endsWith(`/${t}`))?.to ?? "") : null);
      const layout = rel(p, "slideLayout");
      const master = rel(layout, "slideMaster");
      const themePart = rel(master, "theme");
      const theme = new Map<string, string>();
      for (const c of deep(themePart?.xml, "clrScheme")[0]?.children ?? []) theme.set(c.localName, `#${c.firstElementChild?.getAttribute("lastClr") ?? c.firstElementChild?.getAttribute("val") ?? "000000"}`);
      const map = kid(master?.xml, "clrMap");
      for (const a of map?.attributes ?? []) if (theme.has(a.value)) theme.set(a.localName, theme.get(a.value)!);
      const face = (n: string) => kid(deep(themePart?.xml, n)[0], "latin")?.getAttribute("typeface") || "Calibri";
      this.slides.push({ ...p, layout, master, theme, fonts: { major: face("majorFont"), minor: face("minorFont") }, hidden: p.xml.getAttribute("show") === "0" });
    }
    if (!this.slides.length) throw new Error("There are no slides in this file.");
  }

  private part(p: string): Part | null {
    const known = this.parts.get(p);
    if (known) return known;
    if (!this.files[p]) return null;
    const read = (x: string) => new DOMParser().parseFromString(strFromU8(this.files[x]), "application/xml").documentElement;
    const dir = p.slice(0, p.lastIndexOf("/"));
    const rp = `${dir}/_rels/${p.slice(dir.length + 1)}.rels`;
    const rels = new Map(
      this.files[rp]
        ? [...read(rp).children].map((r) => {
            const t = r.getAttribute("Target") ?? "";
            const to = r.getAttribute("TargetMode") === "External" ? t : t.startsWith("/") ? t.slice(1) : new URL(t, `http://x/${dir}/`).pathname.slice(1);
            return [r.getAttribute("Id")!, { to: decodeURIComponent(to), type: r.getAttribute("Type") ?? "" }] as const;
          })
        : [],
    );
    const part = { path: p, xml: read(p), rels };
    this.parts.set(p, part);
    return part;
  }
  private url(p: string): string {
    if (!this.urls.has(p) && this.files[p]) this.urls.set(p, URL.createObjectURL(new Blob([this.files[p] as BlobPart], { type: typeOf(p) })));
    return this.urls.get(p) ?? "";
  }
  close() {
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
  }

  // ───── colours and fills ─────

  private color(e: Element | undefined, s: Slide, own?: string): string | undefined {
    const c = e && [...e.children].find((x) => /Clr$/.test(x.localName));
    if (!c) return;
    const v = c.getAttribute("val") ?? "";
    let hex = c.localName === "srgbClr" ? `#${v}` : c.localName === "sysClr" ? `#${c.getAttribute("lastClr") ?? "000000"}` : c.localName === "prstClr" ? ({ black: "#000000", white: "#ffffff", red: "#ff0000", green: "#008000", blue: "#0000ff", yellow: "#ffff00", gray: "#808080" }[v] ?? "#808080") : v === "phClr" ? (own ?? "#808080") : (s.theme.get(v) ?? "#000000");
    let alpha = 1;
    for (const m of c.children) {
      const k = num(m, "val") / 100000;
      if (m.localName === "lumMod") hex = mix(hex, (h, a, l) => [h, a, l * k]);
      else if (m.localName === "lumOff") hex = mix(hex, (h, a, l) => [h, a, l + k]);
      else if (m.localName === "satMod") hex = mix(hex, (h, a, l) => [h, a * k, l]);
      else if (m.localName === "shade") hex = mix(hex, (h, a, l) => [h, a, l * k]);
      else if (m.localName === "tint") hex = mix(hex, (h, a, l) => [h, a, l * k + 1 - k]);
      else if (m.localName === "alpha") alpha = k;
    }
    return alpha < 1 ? `${hex}${Math.round(alpha * 255).toString(16).padStart(2, "0")}` : hex;
  }
  /** CSS for a background; undefined: nothing is said about it. */
  private fill(e: Element | undefined, s: Slide, from: Part, own?: string): string | undefined {
    if (!e) return;
    if (kid(e, "noFill")) return "none";
    const solid = kid(e, "solidFill");
    if (solid) return this.color(solid, s, own);
    const g = kid(e, "gradFill");
    if (g) {
      const stops = kids(kid(g, "gsLst"), "gs").sort((a, b) => num(a, "pos") - num(b, "pos")).map((x) => `${this.color(x, s, own)} ${num(x, "pos") / 1000}%`);
      if (stops.length < 2) return stops[0]?.split(" ")[0];
      return kid(g, "path") ? `radial-gradient(circle, ${stops.join(",")})` : `linear-gradient(${num(kid(g, "lin"), "ang") / 60000 + 90}deg, ${stops.join(",")})`;
    }
    const b = kid(e, "blipFill");
    if (b) {
      const u = this.blip(b, from);
      if (u) return `url("${u}") center / 100% 100% no-repeat`;
    }
    const p = kid(e, "pattFill");
    if (p) return this.color(kid(p, "fgClr"), s);
    return;
  }
  private blip(b: Element, from: Part): string {
    const id = [...(kid(b, "blip")?.attributes ?? [])].find((x) => x.localName === "embed")?.value;
    const to = from.rels.get(id ?? "")?.to ?? "";
    return /\.(emf|wmf|tiff?)$/i.test(to) ? "" : this.url(to);
  }

  // ───── a slide ─────

  draw(i: number): HTMLElement {
    const s = this.slides[i];
    const el = document.createElement("div");
    el.className = "slide";
    Object.assign(el.style, { width: `${this.w}px`, height: `${this.h}px`, background: "#fff" });
    for (const p of [s.master, s.layout, s] as (Part | null)[]) {
      const bg = path(p?.xml, "cSld", "bg");
      const ref = kid(bg, "bgRef");
      const f = this.fill(kid(bg, "bgPr"), s, p!) ?? (ref ? this.color(ref, s) : undefined);
      if (f && f !== "none") el.style.background = f;
    }
    // What the design has under it, without its empty places.
    const under = s.xml.getAttribute("showMasterSp") === "0" ? [] : s.layout?.xml.getAttribute("showMasterSp") === "0" ? [s.layout] : [s.master, s.layout];
    for (const p of under) if (p) this.tree(path(p.xml, "cSld", "spTree"), el, s, p, true);
    this.tree(path(s.xml, "cSld", "spTree"), el, s, s, false);
    return el;
  }
  private tree(t: Element | undefined, into: HTMLElement, s: Slide, from: Part, design: boolean) {
    for (let e of t?.children ?? []) {
      if (e.localName === "AlternateContent") e = (kid(e, "Fallback") ?? kid(e, "Choice"))?.firstElementChild ?? e;
      const hidden = [...e.children].some((x) => kid(x, "cNvPr")?.getAttribute("hidden") === "1");
      if (hidden || (design && deep(e, "ph").length)) continue;
      try {
        if (e.localName === "sp" || e.localName === "cxnSp") this.shape(e, into, s, from);
        else if (e.localName === "pic") this.shape(e, into, s, from);
        else if (e.localName === "graphicFrame") this.frame(e, into, s, from);
        else if (e.localName === "grpSp") {
          const x = path(e, "grpSpPr", "xfrm");
          const g = this.box(x, into);
          if (!g) continue;
          const [ext, chOff, chExt] = [kid(x, "ext"), kid(x, "chOff"), kid(x, "chExt")];
          const inner = document.createElement("div");
          const [kx, ky] = [num(ext, "cx") / (num(chExt, "cx") || 1), num(ext, "cy") / (num(chExt, "cy") || 1)];
          inner.style.cssText = `position:absolute;transform-origin:0 0;transform:scale(${kx || 1},${ky || 1}) translate(${-num(chOff, "x") / PX}px,${-num(chOff, "y") / PX}px)`;
          g.append(inner);
          this.tree(e, inner, s, from, design);
        }
      } catch {
        // One strange shape doesn't spoil the slide.
      }
    }
  }
  private box(x: Element | undefined, into: HTMLElement): HTMLElement | null {
    if (!x) return null;
    const [off, ext] = [kid(x, "off"), kid(x, "ext")];
    const el = document.createElement("div");
    const turn = [num(x, "rot") ? `rotate(${num(x, "rot") / 60000}deg)` : "", x.getAttribute("flipH") === "1" ? "scaleX(-1)" : "", x.getAttribute("flipV") === "1" ? "scaleY(-1)" : ""].join(" ").trim();
    Object.assign(el.style, { position: "absolute", left: `${num(off, "x") / PX}px`, top: `${num(off, "y") / PX}px`, width: `${num(ext, "cx") / PX}px`, height: `${num(ext, "cy") / PX}px`, transform: turn });
    into.append(el);
    return el;
  }
  /** The same place in the layout and in the master. */
  private heirs(e: Element, s: Slide): Element[] {
    const ph = deep(kid(e, "nvSpPr") ?? kid(e, "nvPicPr"), "ph")[0];
    if (!ph) return [];
    const [type, idx] = [ph.getAttribute("type") ?? "body", ph.getAttribute("idx")];
    const same = (t: string) => (t === "ctrTitle" ? "title" : t === "subTitle" || t === "obj" ? "body" : t);
    const find = (p: Part | null, byIdx: boolean) => {
      const all = deep(path(p?.xml, "cSld", "spTree"), "ph");
      const hit = (byIdx && idx !== null && all.find((x) => x.getAttribute("idx") === idx)) || all.find((x) => same(x.getAttribute("type") ?? "body") === same(type));
      return hit ? (hit.closest("*|sp") ?? hit.parentElement!.parentElement!.parentElement!) : null;
    };
    return [find(s.layout, true), find(s.master, false)].filter((x): x is Element => !!x);
  }

  private shape(e: Element, into: HTMLElement, s: Slide, from: Part) {
    const heirs = this.heirs(e, s);
    const chain = [e, ...heirs];
    const pr = kid(e, "spPr");
    const x = chain.map((c) => path(c, "spPr", "xfrm")).find((c) => c && kid(c, "ext"));
    const el = this.box(x, into);
    if (!el) return;
    const [w, h] = [parseFloat(el.style.width), parseFloat(el.style.height)];
    const st = kid(e, "style");
    const first = <T,>(f: (c: Element) => T | undefined): T | undefined => {
      for (const c of chain) {
        const v = f(c);
        if (v !== undefined) return v;
      }
      return undefined;
    };
    const ref = kid(st, "fillRef");
    const fill = first((c) => this.fill(kid(c, "spPr"), s, from)) ?? (ref && num(ref, "idx") ? this.color(ref, s) : undefined);
    const ln = first((c) => path(c, "spPr", "ln"));
    const lref = kid(st, "lnRef");
    const stroke = kid(ln, "noFill") ? undefined : (this.color(kid(ln, "solidFill"), s) ?? (lref && num(lref, "idx") ? this.color(lref, s) : undefined));
    const wide = stroke ? Math.max(0.75, num(ln, "w", 9525) / PX) : 0;
    const geom = first((c) => path(c, "spPr", "prstGeom"))?.getAttribute("prst") ?? "rect";
    const cust = path(pr, "custGeom", "pathLst");
    const adj = deep(path(pr, "prstGeom", "avLst"), "gd").map((g) => Number(g.getAttribute("fmla")?.split(" ")[1] ?? 0) / 100000);
    const dash = path(ln, "prstDash")?.getAttribute("val");

    if (e.localName === "pic") {
      const bf = kid(e, "blipFill")!;
      const u = this.blip(bf, from);
      const img = document.createElement(u ? "img" : "span");
      if (img instanceof HTMLImageElement) {
        img.src = u;
        img.draggable = false;
      } else img.className = "slide__none";
      const c = kid(bf, "srcRect");
      const [l, t, r, b] = ["l", "t", "r", "b"].map((k) => num(c, k) / 100000);
      Object.assign(img.style, { position: "absolute", width: `${100 / (1 - l - r)}%`, height: `${100 / (1 - t - b)}%`, left: `${(-l * 100) / (1 - l - r)}%`, top: `${(-t * 100) / (1 - t - b)}%`, maxWidth: "none" });
      Object.assign(el.style, { overflow: "hidden", borderRadius: geom === "ellipse" ? "50%" : geom === "roundRect" ? `${(adj[0] ?? 0.16667) * Math.min(w, h)}px` : "", boxShadow: wide ? `0 0 0 ${wide}px ${stroke}` : "" });
      el.append(img);
      return;
    }
    const css: Record<string, string> = { rect: "0", roundRect: `${(adj[0] ?? 0.16667) * Math.min(w, h)}px`, ellipse: "50%", flowChartTerminator: "999px", flowChartProcess: "0", flowChartAlternateProcess: "8px", round2SameRect: `${(adj[0] ?? 0.16667) * Math.min(w, h)}px ${(adj[0] ?? 0.16667) * Math.min(w, h)}px 0 0` };
    if (!cust && (geom in css || !(geom in SHAPES))) {
      if (fill && fill !== "none") el.style.background = fill;
      el.style.borderRadius = css[geom] ?? "0";
      if (wide) Object.assign(el.style, { border: `${wide}px ${dash && dash !== "solid" ? "dashed" : "solid"} ${stroke}`, boxSizing: "border-box" });
    } else {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", `0 0 ${Math.max(w, 0.01)} ${Math.max(h, 0.01)}`);
      svg.style.cssText = "position:absolute;inset:0;width:100%;height:100%;overflow:visible";
      const add = (d: string, open: boolean) => {
        const p = document.createElementNS(svg.namespaceURI, "path");
        p.setAttribute("d", d);
        const plain = fill?.startsWith("#") ? fill : /#[0-9a-f]{6,8}/i.exec(fill ?? "")?.[0];
        p.setAttribute("fill", open || !plain ? "none" : plain);
        if (wide) {
          p.setAttribute("stroke", stroke!);
          p.setAttribute("stroke-width", String(wide));
          if (dash && dash !== "solid") p.setAttribute("stroke-dasharray", `${wide * 4} ${wide * 3}`);
        }
        svg.append(p);
        for (const [end, at] of [["tailEnd", 1], ["headEnd", 0]] as const) {
          const t = kid(ln, end)?.getAttribute("type");
          if (!open || !t || t === "none") continue;
          const pts = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
          const [a, b] = at ? [pts[pts.length - 2], pts[pts.length - 1]] : [pts[1], pts[0]];
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
          const z = 4 + wide * 3;
          const q = document.createElementNS(svg.namespaceURI, "path");
          q.setAttribute("d", `M${b}L${[b[0] - z * Math.cos(ang - 0.42), b[1] - z * Math.sin(ang - 0.42)]}L${[b[0] - z * Math.cos(ang + 0.42), b[1] - z * Math.sin(ang + 0.42)]}Z`);
          q.setAttribute("fill", stroke!);
          svg.append(q);
        }
      };
      if (cust)
        for (const p of kids(cust, "path")) {
          const [kx, ky] = [w / (num(p, "w") || w * PX), h / (num(p, "h") || h * PX)];
          let d = "";
          for (const c of p.children) {
            const pts = kids(c, "pt").map((q) => `${num(q, "x") * kx},${num(q, "y") * ky}`);
            d += { moveTo: "M", lnTo: "L", cubicBezTo: "C", quadBezTo: "Q", close: "Z" }[c.localName] ?? "";
            d += pts.join(" ");
          }
          add(d, p.getAttribute("fill") === "none");
        }
      else add(SHAPES[geom](w, h, adj), /onnector|^line$/.test(geom));
      el.append(svg);
    }
    const body = kid(e, "txBody");
    if (body) this.text(body, el, s, from, { heirs, flip: x?.getAttribute("flipH") === "1", color: this.color(kid(st, "fontRef"), s), ph: deep(kid(e, "nvSpPr"), "ph")[0] });
  }

  // ───── text ─────

  private ink(rPr: Element | undefined, s: Slide): Ink {
    if (!rPr) return {};
    const face = kid(rPr, "latin")?.getAttribute("typeface");
    const bool = (a: string) => (rPr.hasAttribute(a) ? /^(1|true)$/.test(rPr.getAttribute(a)!) : undefined);
    const out: Ink = { size: rPr.hasAttribute("sz") ? num(rPr, "sz") / 75 : undefined, bold: bool("b"), italic: bool("i"), under: rPr.hasAttribute("u") ? rPr.getAttribute("u") !== "none" : undefined, color: this.color(kid(rPr, "solidFill") ?? path(rPr, "gradFill", "gsLst", "gs"), s), font: face === "+mj-lt" ? s.fonts.major : face === "+mn-lt" ? s.fonts.minor : (face ?? undefined), caps: rPr.hasAttribute("cap") ? rPr.getAttribute("cap") === "all" : undefined };
    return out;
  }
  private text(body: Element, el: HTMLElement, s: Slide, from: Part, how: { heirs: Element[]; flip?: boolean; color?: string; ph?: Element; bold?: boolean }) {
    const type = how.ph ? (how.ph.getAttribute("type") ?? "body") : null;
    const styles = kid(s.master?.xml, "txStyles");
    const kind = type && /itle$/.test(type) && type !== "subTitle" ? "titleStyle" : type && ["body", "subTitle", "obj"].includes(type) ? "bodyStyle" : "otherStyle";
    const lists = [this.defaults, kid(styles, kind), ...how.heirs.slice().reverse().map((x) => path(x, "txBody", "lstStyle")), kid(body, "lstStyle")];
    const bodies = [kid(body, "bodyPr"), ...how.heirs.map((x) => path(x, "txBody", "bodyPr"))].filter((x): x is Element => !!x);
    const attr = (a: string, or: string) => bodies.find((b) => b.hasAttribute(a))?.getAttribute(a) ?? or;
    const inset = ["tIns", "rIns", "bIns", "lIns"].map((k) => `${Number(attr(k, k[0] === "l" || k[0] === "r" ? "91440" : "45720")) / PX}px`).join(" ");
    const fit = bodies.map((b) => kid(b, "normAutofit")).find(Boolean);
    const scale = num(fit, "fontScale", 100000) / 100000;
    const tight = 1 - num(fit, "lnSpcReduction") / 100000;
    const box = document.createElement("div");
    const anchor = attr("anchor", "t");
    const vert = attr("vert", "horz");
    Object.assign(box.style, { position: "absolute", inset: "0", padding: inset, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: anchor === "ctr" ? "center" : anchor === "b" ? "flex-end" : "flex-start", transform: how.flip ? "scaleX(-1)" : "", whiteSpace: attr("wrap", "square") === "none" ? "pre" : "pre-wrap", writingMode: vert === "vert" ? "vertical-rl" : vert === "vert270" ? "sideways-lr" : "" });
    if (attr("wrap", "square") === "none" && anchor === "ctr") box.style.alignItems = "center";
    const counts: number[] = [];
    for (const p of kids(body, "p")) {
      const pPr = kid(p, "pPr");
      const lvl = num(pPr, "lvl");
      const levels = [...lists.map((l) => kid(l, `lvl${lvl + 1}pPr`)), pPr];
      const last = (a: string) => levels.filter((l) => l?.hasAttribute(a)).pop()?.getAttribute(a);
      const lastKid = (...names: string[]) => levels.map((l) => l && [...l.children].find((c) => names.includes(c.localName))).filter(Boolean).pop();
      let ink: Ink = { size: 24, color: s.theme.get("tx1") ?? "#000", font: s.fonts.minor };
      const under = (i: Ink) => (ink = { ...ink, ...(Object.fromEntries(Object.entries(i).filter(([, v]) => v !== undefined)) as Ink) });
      for (const l of levels) under(this.ink(kid(l, "defRPr"), s));
      if (how.color) under({ color: how.color });
      if (how.bold) under({ bold: true });
      const el2 = document.createElement("p");
      const algn = last("algn");
      const css = (e: HTMLElement, i: Ink) => Object.assign(e.style, { fontSize: `${(i.size ?? 24) * scale}px`, fontWeight: i.bold ? "700" : "400", fontStyle: i.italic ? "italic" : "", textDecoration: i.under ? "underline" : "", color: i.color ?? "", fontFamily: `"${i.font}", "Segoe UI", sans-serif`, textTransform: i.caps ? "uppercase" : "" });
      css(el2, { ...ink, ...Object.fromEntries(Object.entries(this.ink(kid(p, "endParaRPr"), s)).filter(([k, v]) => k === "size" && v !== undefined && !kid(p, "r"))) });
      const space = (n: string) => {
        const e = lastKid(n);
        return kid(e, "spcPts") ? num(kid(e, "spcPts"), "val") / 75 : kid(e, "spcPct") ? (num(kid(e, "spcPct"), "val") / 100000) * (ink.size ?? 24) * scale : 0;
      };
      const ls = lastKid("lnSpc");
      const [mar, ind] = [Number(last("marL") ?? 0) / PX, Number(last("indent") ?? 0) / PX];
      Object.assign(el2.style, { margin: "0", textAlign: algn === "ctr" ? "center" : algn === "r" ? "right" : algn === "just" ? "justify" : "", paddingLeft: `${mar}px`, textIndent: `${ind}px`, marginTop: `${space("spcBef") * scale}px`, marginBottom: `${space("spcAft") * scale}px`, lineHeight: kid(ls, "spcPts") ? `${num(kid(ls, "spcPts"), "val") / 75}px` : String((num(kid(ls, "spcPct"), "val", 100000) / 100000) * 1.2 * tight), minHeight: "1.2em" });
      const bu = lastKid("buNone", "buChar", "buAutoNum", "buBlip");
      const has = deep(p, "t").some((t) => t.textContent);
      if (bu && bu.localName !== "buNone" && has) {
        counts[lvl] = (counts[lvl] ?? num(bu, "startAt", 1) - 1) + 1;
        counts.length = lvl + 1;
        const n = counts[lvl];
        const t = bu.getAttribute("type") ?? "";
        const word = bu.localName === "buAutoNum" ? (/^alpha/.test(t) ? String.fromCharCode((/Uc/.test(t) ? 64 : 96) + ((n - 1) % 26) + 1) : String(n)) + (/ParenR/.test(t) ? ")" : /Period/.test(t) ? "." : "") : (bu.getAttribute("char") ?? "•");
        // Bullets from Wingdings look like letters elsewhere.
        const sign = /wingdings|symbol/i.test(lastKid("buFont")?.getAttribute("typeface") ?? "") ? ({ "§": "▪", "Ø": "➢", "ü": "✓", "q": "❑", "v": "❖", "à": "→", "·": "•" }[word] ?? "•") : word;
        el2.dataset.bullet = sign;
        el2.style.setProperty("--hang", ind < 0 ? `${-ind}px` : "1.2em");
        const c = this.color(lastKid("buClr"), s);
        if (c) el2.style.setProperty("--bullet", c);
      } else if (!bu || bu.localName === "buNone") counts.length = Math.min(counts.length, lvl);
      for (const r of p.children) {
        if (r.localName === "br") el2.append(document.createElement("br"));
        if (r.localName !== "r" && r.localName !== "fld") continue;
        const span = document.createElement("span");
        const own = this.ink(kid(r, "rPr"), s);
        const link = kid(kid(r, "rPr"), "hlinkClick");
        if (link) Object.assign(own, { under: true, color: s.theme.get("hlink") ?? own.color });
        css(span, { ...ink, ...(Object.fromEntries(Object.entries(own).filter(([, v]) => v !== undefined)) as Ink) });
        const base = num(kid(r, "rPr"), "baseline");
        if (base) Object.assign(span.style, { verticalAlign: base > 0 ? "super" : "sub", fontSize: "0.66em" });
        const t = kid(r, "t");
        span.append(document.createTextNode(r.localName === "fld" && r.getAttribute("type") === "slidenum" ? String(this.slides.indexOf(s) + 1) : (t?.textContent ?? "")));
        if (t && r.localName === "r") this.piece.set(span.firstChild!, t);
        el2.append(span);
      }
      if (from === s || from.path === s.path) this.para.set(el2, { p, path: s.path });
      box.append(el2);
    }
    el.append(box);
  }
  private piece = new WeakMap<Node, Element>();
  private para = new WeakMap<Element, { p: Element; path: string }>();
  mine = (p: Element) => this.para.has(p);

  /** You typed in this paragraph. */
  typed(el: Element) {
    const it = this.para.get(el);
    if (!it) return;
    const ts = kids(it.p, "r").map((r) => kid(r, "t")!).filter(Boolean);
    const now = new Map(ts.map((t) => [t, ""]));
    let last: Element | null = null;
    let early = "";
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode as Text;
      const t = this.piece.get(n);
      if (t && now.has(t)) last = t;
      if (last) {
        now.set(last, early + now.get(last)! + n.data);
        early = "";
      } else early += n.data;
    }
    if (early) {
      let t = ts[0];
      if (!t) {
        const doc = it.p.ownerDocument;
        const r = doc.createElementNS(A, "a:r");
        const end = kid(it.p, "endParaRPr");
        if (end) {
          const pr = doc.createElementNS(A, "a:rPr");
          for (const a of end.attributes) pr.setAttribute(a.name, a.value);
          for (const c of end.children) pr.append(c.cloneNode(true));
          r.append(pr);
        }
        t = doc.createElementNS(A, "a:t");
        r.append(t);
        it.p.insertBefore(r, end ?? null);
      }
      now.set(t, early);
      const w2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (w2.nextNode()) this.piece.set(w2.currentNode, t);
    }
    for (const [t, v] of now) t.textContent = v.replace(/[\0-\x08\x0b\x0c\x0e-\x1f\n]/g, "");
    this.changed.add(it.path);
  }

  notes(i: number): string {
    const s = this.slides[i];
    const n = this.part([...s.rels.values()].find((r) => r.type.endsWith("/notesSlide"))?.to ?? "");
    const body = deep(n?.xml, "sp").find((sp) => deep(sp, "ph").some((p) => p.getAttribute("type") === "body"));
    return deep(body, "p").map((p) => deep(p, "t").map((t) => t.textContent).join("")).join("\n").trim();
  }
  words = (i: number) => deep(path(this.slides[i].xml, "cSld"), "p").map((p) => deep(p, "t").map((t) => t.textContent).join("")).filter(Boolean).join("\n");

  // ───── tables and charts ─────

  private frame(e: Element, into: HTMLElement, s: Slide, from: Part) {
    const el = this.box(kid(e, "xfrm"), into);
    if (!el) return;
    const tbl = deep(e, "tbl")[0];
    if (tbl) {
      const pr = kid(tbl, "tblPr");
      const [accent, light] = [s.theme.get("accent1") ?? "#4472c4", "#ffffff"];
      const table = document.createElement("table");
      const styled = !!kid(pr, "tableStyleId");
      const cols = kids(kid(tbl, "tblGrid"), "gridCol").map((c) => num(c, "w") / PX);
      table.innerHTML = `<colgroup>${cols.map((c) => `<col style="width:${c}px">`).join("")}</colgroup>`;
      table.style.cssText = `border-collapse:collapse;table-layout:fixed;width:${cols.reduce((a, b) => a + b, 0)}px`;
      kids(tbl, "tr").forEach((tr, y) => {
        const row = table.insertRow();
        row.style.height = `${num(tr, "h") / PX}px`;
        for (const tc of kids(tr, "tc")) {
          if (tc.getAttribute("hMerge") === "1" || tc.getAttribute("vMerge") === "1") continue;
          const td = row.insertCell();
          td.colSpan = num(tc, "gridSpan", 1);
          td.rowSpan = num(tc, "rowSpan", 1);
          const head = y === 0 && pr?.getAttribute("firstRow") === "1";
          const band = pr?.getAttribute("bandRow") === "1" && y % 2 === 1;
          const own = this.fill(kid(tc, "tcPr"), s, from);
          td.style.cssText = `position:relative;padding:0;border:1px solid ${styled ? light : "rgba(0,0,0,.35)"};vertical-align:${{ ctr: "middle", b: "bottom" }[kid(tc, "tcPr")?.getAttribute("anchor") ?? ""] ?? "top"}`;
          td.style.background = own ?? (styled ? (head ? accent : mix(accent, (h, a, l) => [h, a, l + (1 - l) * (band ? 0.75 : 0.88)])) : "");
          const body = kid(tc, "txBody");
          if (!body) continue;
          this.text(body, td, s, from, { heirs: [], bold: head, color: head && styled ? light : undefined });
          Object.assign((td.lastElementChild as HTMLElement).style, { position: "static", justifyContent: "normal" });
        }
      });
      el.append(table);
      return;
    }
    const id = [...(deep(e, "chart")[0]?.attributes ?? [])].find((x) => x.localName === "id")?.value;
    const c = this.part(from.rels.get(id ?? "")?.to ?? "");
    if (c) this.chart(c.xml, el, s);
    else {
      // SmartArt: PowerPoint keeps a drawing of it.
      const data = [...from.rels.values()].find((r) => r.type.endsWith("/diagramDrawing"));
      const d = data && deep(e, "relIds").length ? this.part(data.to) : null;
      if (d) this.tree(deep(d.xml, "spTree")[0], el, s, d, false);
      else el.className = "slide__none";
    }
  }
  private chart(c: Element, el: HTMLElement, s: Slide) {
    const plot = deep(c, "plotArea")[0];
    const kind = [...(plot?.children ?? [])].find((x) => /Chart$/.test(x.localName));
    const pts = (e: Element | undefined) => {
      const out: string[] = [];
      for (const p of deep(e, "pt")) out[num(p, "idx")] = deep(p, "v")[0]?.textContent ?? "";
      return out;
    };
    const series = deep(plot, "ser").map((x, i) => ({ name: pts(kid(x, "tx"))[0] ?? "", cats: pts(kid(x, "cat")), v: Array.from(pts(kid(x, "val") ?? kid(x, "yVal")), Number).map((n) => n || 0), color: this.color(path(x, "spPr", "solidFill") ?? path(x, "spPr", "ln", "solidFill"), s) ?? s.theme.get(`accent${(i % 6) + 1}`) ?? "#888" }));
    const [w, h] = [parseFloat(el.style.width), parseFloat(el.style.height)];
    if (!kind || !series.some((x) => x.v.length)) return void (el.className = "slide__none");
    const svg = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="position:absolute;inset:0;font:12px 'Segoe UI',sans-serif">`];
    const clean = (t: string) => t.replace(/[&<>"]/g, (x) => `&#${x.charCodeAt(0)};`);
    const ink = s.theme.get("tx1") ?? "#444";
    const title = deep(kid(kid(c, "chart"), "title"), "t").map((t) => t.textContent).join("");
    const top = title ? 34 : 12;
    if (title) svg.push(`<text x="${w / 2}" y="22" text-anchor="middle" font-size="16" fill="${ink}">${clean(title)}</text>`);
    const cats = series.find((x) => x.cats.length)?.cats ?? [];
    const n = Math.max(...series.map((x) => x.v.length));
    const bottom = h - 26;
    if (/pie|doughnut/i.test(kind.localName)) {
      const v = series[0].v;
      const sum = v.reduce((a, b) => a + b, 0) || 1;
      const r = Math.min(w, bottom - top) / 2 - 4;
      const [cx, cy] = [w / 2, (top + bottom) / 2];
      let a = -Math.PI / 2;
      v.forEach((x, i) => {
        const b = a + (x / sum) * Math.PI * 2 * 0.99999;
        svg.push(`<path fill="${s.theme.get(`accent${(i % 6) + 1}`)}" stroke="#fff" d="M${cx},${cy}L${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}A${r},${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${cx + r * Math.cos(b)},${cy + r * Math.sin(b)}Z"/>`);
        a = b;
      });
      if (/doughnut/i.test(kind.localName)) svg.push(`<circle cx="${cx}" cy="${cy}" r="${r * 0.55}" fill="#fff"/>`);
    } else {
      const flat = kid(kind, "barDir")?.getAttribute("val") === "bar";
      const stack = /tacked/.test(kid(kind, "grouping")?.getAttribute("val") ?? "");
      const sums = Array.from({ length: n }, (_, i) => series.reduce((a, x) => a + Math.max(0, x.v[i] ?? 0), 0));
      const max = Math.max(...(stack ? sums : series.flatMap((x) => x.v)), 0) || 1;
      const min = Math.min(...series.flatMap((x) => x.v), 0);
      const left = flat ? 84 : 40;
      const pos = (v: number) => (v - min) / (max - min);
      for (let g = 0; g <= 4; g++) {
        const v = min + ((max - min) * g) / 4;
        const label = Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : String(Math.round(v * 10) / 10);
        const y = bottom - (bottom - top) * (g / 4);
        const x = left + (w - left - 12) * (g / 4);
        svg.push(flat ? `<path d="M${x},${top}V${bottom}" stroke="#8883"/><text x="${x}" y="${bottom + 15}" text-anchor="middle" fill="${ink}">${label}</text>` : `<path d="M${left},${y}H${w - 12}" stroke="#8883"/><text x="${left - 6}" y="${y + 4}" text-anchor="end" fill="${ink}">${label}</text>`);
      }
      const step = (flat ? bottom - top : w - left - 12) / n;
      const bars = /bar/i.test(kind.localName);
      for (let i = 0; i < n; i++) {
        const at = (flat ? top : left) + step * (i + 0.5);
        svg.push(flat ? `<text x="${left - 6}" y="${at + 4}" text-anchor="end" fill="${ink}">${clean(cats[i] ?? "").slice(0, 12)}</text>` : `<text x="${at}" y="${bottom + 16}" text-anchor="middle" fill="${ink}">${clean(cats[i] ?? "").slice(0, Math.max(3, Math.floor(step / 6)))}</text>`);
        if (!bars) continue;
        const bw = (step * 0.7) / (stack ? 1 : series.length);
        let base = 0;
        series.forEach((x, k) => {
          const v = x.v[i] ?? 0;
          const [a, b] = [pos(stack ? base : Math.min(0, v)), pos(stack ? base + v : Math.max(0, v))];
          base += v;
          const o = at - step * 0.35 + (stack ? 0 : k * bw);
          svg.push(flat ? `<rect fill="${x.color}" x="${left + (w - left - 12) * a}" width="${(w - left - 12) * (b - a)}" y="${o}" height="${bw * 0.94}"/>` : `<rect fill="${x.color}" y="${bottom - (bottom - top) * b}" height="${(bottom - top) * (b - a)}" x="${o}" width="${bw * 0.94}"/>`);
        });
      }
      if (!bars) for (const x of series) svg.push(`<polyline fill="none" stroke="${x.color}" stroke-width="2.5" points="${x.v.map((v, i) => `${left + step * (i + 0.5)},${bottom - (bottom - top) * pos(v)}`).join(" ")}"/>`);
    }
    svg.push("</svg>");
    el.innerHTML = svg.join("");
  }

  save(): Uint8Array {
    const out: Record<string, Uint8Array> = {};
    for (const [k, v] of Object.entries(this.files)) {
      const p = this.changed.has(k) && this.parts.get(k);
      out[k] = p ? strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${new XMLSerializer().serializeToString(p.xml)}`) : v;
    }
    return zipSync(out, { level: 6 });
  }
}

const poly = (w: number, h: number, ...p: [number, number][]) => `M${p.map(([x, y]) => `${x * w},${y * h}`).join("L")}Z`;
const SHAPES: Record<string, (w: number, h: number, adj: number[]) => string> = {
  line: (w, h) => `M0,0L${w},${h}`,
  straightConnector1: (w, h) => `M0,0L${w},${h}`,
  bentConnector3: (w, h, [a = 0.5]) => `M0,0L${w * a},0L${w * a},${h}L${w},${h}`,
  bentConnector2: (w, h) => `M0,0L${w},0L${w},${h}`,
  curvedConnector3: (w, h) => `M0,0C${w / 2},0 ${w / 2},${h} ${w},${h}`,
  triangle: (w, h, [a = 0.5]) => poly(w, h, [a, 0], [1, 1], [0, 1]),
  rtTriangle: (w, h) => poly(w, h, [0, 0], [1, 1], [0, 1]),
  diamond: (w, h) => poly(w, h, [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]),
  flowChartDecision: (w, h) => poly(w, h, [0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]),
  parallelogram: (w, h, [a = 0.25]) => poly(w, h, [(a * h) / w, 0], [1, 0], [1 - (a * h) / w, 1], [0, 1]),
  trapezoid: (w, h, [a = 0.25]) => poly(w, h, [(a * h) / w, 0], [1 - (a * h) / w, 0], [1, 1], [0, 1]),
  hexagon: (w, h, [a = 0.25]) => poly(w, h, [(a * h) / w, 0], [1 - (a * h) / w, 0], [1, 0.5], [1 - (a * h) / w, 1], [(a * h) / w, 1], [0, 0.5]),
  pentagon: (w, h) => poly(w, h, [0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]),
  homePlate: (w, h, [a = 0.5]) => poly(w, h, [0, 0], [1 - (a * h) / w, 0], [1, 0.5], [1 - (a * h) / w, 1], [0, 1]),
  chevron: (w, h, [a = 0.5]) => poly(w, h, [0, 0], [1 - (a * h) / w, 0], [1, 0.5], [1 - (a * h) / w, 1], [0, 1], [(a * h) / w, 0.5]),
  rightArrow: (w, h, [a = 0.5, b = 0.5]) => poly(w, h, [0, 0.5 - a / 2], [1 - (b * h) / w, 0.5 - a / 2], [1 - (b * h) / w, 0], [1, 0.5], [1 - (b * h) / w, 1], [1 - (b * h) / w, 0.5 + a / 2], [0, 0.5 + a / 2]),
  leftArrow: (w, h, [a = 0.5, b = 0.5]) => poly(w, h, [1, 0.5 - a / 2], [(b * h) / w, 0.5 - a / 2], [(b * h) / w, 0], [0, 0.5], [(b * h) / w, 1], [(b * h) / w, 0.5 + a / 2], [1, 0.5 + a / 2]),
  downArrow: (w, h, [a = 0.5, b = 0.5]) => poly(w, h, [0.5 - a / 2, 0], [0.5 + a / 2, 0], [0.5 + a / 2, 1 - (b * w) / h], [1, 1 - (b * w) / h], [0.5, 1], [0, 1 - (b * w) / h], [0.5 - a / 2, 1 - (b * w) / h]),
  upArrow: (w, h, [a = 0.5, b = 0.5]) => poly(w, h, [0.5 - a / 2, 1], [0.5 + a / 2, 1], [0.5 + a / 2, (b * w) / h], [1, (b * w) / h], [0.5, 0], [0, (b * w) / h], [0.5 - a / 2, (b * w) / h]),
  star5: (w, h) => poly(w, h, ...Array.from({ length: 10 }, (_, i): [number, number] => [0.5 + (i % 2 ? 0.2 : 0.5) * Math.sin((i * Math.PI) / 5), 0.53 - (i % 2 ? 0.2 : 0.53) * Math.cos((i * Math.PI) / 5)])),
  plus: (w, h, [a = 0.25]) => poly(w, h, [a, 0], [1 - a, 0], [1 - a, a], [1, a], [1, 1 - a], [1 - a, 1 - a], [1 - a, 1], [a, 1], [a, 1 - a], [0, 1 - a], [0, a], [a, a]),
  wedgeRectCallout: (w, h, [a = -0.2, b = 0.62]) => poly(w, h, [0, 0], [1, 0], [1, 1], [0.42, 1], [0.5 + a, 0.5 + b], [0.17, 1], [0, 1]),
};
