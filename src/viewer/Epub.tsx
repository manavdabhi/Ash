// E-books: chapter after chapter, in letters and colours that suit you.

import { ChevronLeft, ChevronRight, ListTree, MessageCircleQuestion, Type, Volume2 } from "lucide-react";
import DOMPurify from "dompurify";
import { useEffect, useMemo, useRef, useState } from "react";
import { askAbout, Dock, Pop, Row, Sep, speak, Tool, useKeys } from "./parts";
import { bytesOf, mark, marked, type Doc, type Room } from "./store";
import { openZip, typeOf, type Pack } from "./zip";

interface Chapter {
  path: string;
  size: number;
}
interface Look {
  size: number;
  face: "book" | "plain";
  paper: "night" | "warm" | "white";
  wide: number;
}

const kid = (e: Element | Document, n: string) => [...e.getElementsByTagNameNS("*", n)];
const full = (dir: string, to: string) => decodeURIComponent(new URL(to, `http://x/${dir}`).pathname.slice(1));
const goal = (dir: string, to: string) => full(dir, to) + decodeURIComponent(new URL(to, "http://x/").hash);

class BookRoom implements Room {
  at = 0;
  part = 0;
  look: Look;
  urls: string[] = [];
  constructor(
    doc: Doc,
    readonly pack: Pack,
    readonly chapters: Chapter[],
    readonly toc: { name: string; to: string; deep: number }[],
  ) {
    const m = marked<{ at: number; part: number; look: Look }>(doc.info);
    this.at = Math.min(chapters.length - 1, m.at ?? 0);
    this.part = m.part ?? 0;
    this.look = m.look ?? { size: 18, face: "book", paper: "night", wide: 640 };
  }
  /** A chapter as a page's inside: no scripts, pictures from the book. */
  async read(i: number): Promise<string> {
    const { path } = this.chapters[i];
    const text = new TextDecoder().decode(await this.pack.read(path));
    let d = new DOMParser().parseFromString(text, "application/xhtml+xml");
    if (d.getElementsByTagName("parsererror").length) d = new DOMParser().parseFromString(text, "text/html");
    const body = kid(d, "body")[0];
    if (!body) return "";
    for (const img of [...kid(body, "img"), ...kid(body, "image")]) {
      const a = [...img.attributes].find((x) => x.localName === "src" || x.localName === "href");
      if (!a || /^(data|https?):/.test(a.value)) continue;
      const p = full(path, a.value);
      const b = await this.pack.read(p).catch(() => null);
      if (!b) continue;
      const u = URL.createObjectURL(new Blob([b as BlobPart], { type: typeOf(p) }));
      this.urls.push(u);
      a.value = u;
    }
    for (const a of kid(body, "a")) {
      const h = a.getAttribute("href");
      if (h && !/^[a-z]+:/i.test(h)) a.setAttribute("data-to", goal(path, h));
    }
    return DOMPurify.sanitize(body.innerHTML, { ALLOWED_URI_REGEXP: /^(blob:|data:image|https?:|#)/i, ADD_ATTR: ["data-to"], FORBID_TAGS: ["style", "form", "input", "iframe"], FORBID_ATTR: ["style"] });
  }
  drop() {
    for (const u of this.urls.splice(0)) URL.revokeObjectURL(u);
  }
  close = () => this.drop();
}

export async function open(doc: Doc): Promise<Room> {
  const pack = await openZip(doc.info.size, (from, len) => bytesOf(doc.info, from, len));
  const read = async (p: string) => new DOMParser().parseFromString(new TextDecoder().decode(await pack.read(p)), "application/xml");
  const opf = kid(await read("META-INF/container.xml"), "rootfile")[0]?.getAttribute("full-path");
  if (!opf) throw new Error("This book is damaged.");
  if (pack.entries.some((e) => e.name === "META-INF/rights.xml")) throw new Error("This book is locked by the shop it came from (DRM), so only their app can open it.");
  const pkg = await read(opf);
  const items = new Map(kid(pkg, "item").map((i) => [i.getAttribute("id"), { path: full(opf, i.getAttribute("href")!), type: i.getAttribute("media-type") ?? "", props: i.getAttribute("properties") ?? "" }]));
  const chapters = kid(pkg, "itemref").flatMap((r) => {
    const it = items.get(r.getAttribute("idref"));
    return it ? [{ path: it.path, size: pack.entries.find((e) => e.name === it.path)?.size ?? 0 }] : [];
  });
  if (!chapters.length) throw new Error("There are no pages in this book.");
  const toc: { name: string; to: string; deep: number }[] = [];
  const nav = [...items.values()].find((i) => i.props.split(" ").includes("nav"));
  const ncx = items.get(kid(pkg, "spine")[0]?.getAttribute("toc")) ?? [...items.values()].find((i) => i.type.includes("ncx"));
  try {
    if (nav) {
      const n = await read(nav.path);
      const list = kid(n, "nav").find((x) => /toc/.test([...x.attributes].map((a) => a.value).join())) ?? kid(n, "nav")[0];
      for (const a of kid(list, "a")) {
        let deep = -1;
        for (let e: Element | null = a; e && e !== list; e = e.parentElement) if (e.localName === "ol") deep++;
        toc.push({ name: a.textContent!.trim(), to: goal(nav.path, a.getAttribute("href") ?? ""), deep });
      }
    } else if (ncx) {
      for (const p of kid(await read(ncx.path), "navPoint")) {
        let deep = 0;
        for (let e = p.parentElement; e?.localName === "navPoint"; e = e.parentElement) deep++;
        toc.push({ name: kid(p, "text")[0]?.textContent?.trim() ?? "", to: goal(ncx.path, kid(p, "content")[0]?.getAttribute("src") ?? ""), deep });
      }
    }
  } catch {
    // Without a list it can still be read.
  }
  const room = new BookRoom(doc, pack, chapters, toc);
  // Its cover, for the shelf.
  const coverId = kid(pkg, "meta").find((m) => m.getAttribute("name") === "cover")?.getAttribute("content");
  const cover = [...items.values()].find((i) => i.props.includes("cover-image")) ?? items.get(coverId ?? "");
  if (cover && !doc.info.loose) {
    const b = await pack.read(cover.path).catch(() => null);
    const pic = b && (await createImageBitmap(new Blob([b as BlobPart], { type: typeOf(cover.path) }), { resizeWidth: 220 }).catch(() => null));
    if (pic) {
      const c = document.createElement("canvas");
      [c.width, c.height] = [pic.width, Math.min(330, pic.height)];
      c.getContext("2d")!.drawImage(pic, 0, 0);
      mark(doc.key, undefined, 0, c.toDataURL("image/jpeg", 0.75));
    }
  }
  return room;
}

export function View({ doc, room }: { doc: Doc; room: BookRoom }) {
  const [at, setAt] = useState(room.at);
  const [html, setHtml] = useState<string | null>(null);
  const [look, setLook] = useState(room.look);
  const [part, setPart] = useState(0);
  const [talking, setTalking] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const jump = useRef<number | string>(room.part);
  const all = useMemo(() => room.chapters.reduce((n, c) => n + c.size, 0) || 1, [room]);
  const before = useMemo(() => room.chapters.slice(0, at).reduce((n, c) => n + c.size, 0), [room, at]);
  const read = (before + part * room.chapters[at].size) / all;

  useEffect(() => {
    let gone = false;
    room
      .read(at)
      .then((h) => !gone && setHtml(h))
      .catch((e) => !gone && setHtml(`<p>${DOMPurify.sanitize(String(e))}</p>`));
    return () => {
      gone = true;
      room.drop();
    };
  }, [room, at]);
  useEffect(() => {
    if (html === null) return;
    const el = host.current!;
    const j = jump.current;
    const to = () => {
      if (typeof j === "string") page.current?.querySelector(`[id="${CSS.escape(j)}"]`)?.scrollIntoView();
      else el.scrollTop = j * (el.scrollHeight - el.clientHeight);
    };
    to();
    // Pictures make it longer once they're there.
    Promise.all([...page.current!.querySelectorAll("img")].map((i) => i.decode().catch(() => {}))).then(to);
  }, [html]);
  const keep = useRef(() => {});
  keep.current = () => mark(doc.key, { at: room.at, part: room.part, look: room.look }, read);
  useEffect(() => {
    const t = window.setTimeout(() => keep.current(), 900);
    return () => window.clearTimeout(t);
  }, [at, part, look]);
  useEffect(
    () => () => {
      keep.current();
      speak(null);
    },
    [],
  );
  const go = (i: number, to: number | string = 0) => {
    if (i < 0 || i >= room.chapters.length) return;
    jump.current = to;
    room.part = 0;
    if (i === at) {
      if (typeof to === "string") page.current?.querySelector(`[id="${CSS.escape(to)}"]`)?.scrollIntoView();
      else host.current!.scrollTop = 0;
      return;
    }
    room.at = i;
    setPart(0);
    setHtml(null);
    setAt(i);
  };
  const follow = (to: string) => {
    const [p, id] = to.split("#");
    const i = room.chapters.findIndex((c) => c.path === p);
    if (i >= 0) go(i, id || 0);
  };
  const turn = (by: number) => {
    const el = host.current!;
    const end = by > 0 ? el.scrollTop + el.clientHeight >= el.scrollHeight - 6 : el.scrollTop < 6;
    if (end) go(at + by, by < 0 ? 1 : 0);
    else el.scrollBy({ top: by * (el.clientHeight - 70), behavior: "smooth" });
  };
  const put = (p: Partial<Look>) => {
    jump.current = room.part;
    room.look = { ...look, ...p };
    setLook(room.look);
  };
  useKeys((e, k) => {
    if (e.ctrlKey || e.metaKey) return false;
    if (["arrowright", "pagedown", " "].includes(k)) return turn(1), true;
    if (["arrowleft", "pageup"].includes(k)) return turn(-1), true;
    if (k === "arrowdown" || k === "arrowup") return host.current!.scrollBy({ top: k === "arrowdown" ? 90 : -90, behavior: "smooth" }), true;
    if (k === "+" || k === "=") return put({ size: Math.min(34, look.size + 1) }), true;
    if (k === "-") return put({ size: Math.max(12, look.size - 1) }), true;
    return /^[a-z0-9]$/.test(k);
  });
  const words = () => window.getSelection()?.toString().trim() || page.current?.innerText || "";
  // The last heading of the list that lies at or before this chapter.
  const name = [...room.toc].filter((t) => room.chapters.findIndex((c) => c.path === t.to.split("#")[0]) <= at).pop()?.name ?? "";
  return (
    <div className={`vroom epub epub--${look.paper} epub--${look.face}`}>
      <div
        className="epub__room no-slide"
        ref={host}
        onScroll={(e) => {
          const el = e.currentTarget;
          room.part = el.scrollHeight > el.clientHeight ? el.scrollTop / (el.scrollHeight - el.clientHeight) : 1;
          setPart(room.part);
        }}
        onClick={(e) => {
          const a = (e.target as HTMLElement).closest("a");
          if (!a) return;
          e.preventDefault();
          const to = a.getAttribute("data-to");
          if (to) follow(to);
        }}
      >
        <div className="epub__page" ref={page} style={{ fontSize: look.size, maxWidth: look.wide }} dangerouslySetInnerHTML={{ __html: html ?? "" }} />
        {html !== null && at < room.chapters.length - 1 ? (
          <button className="epub__next" onClick={() => go(at + 1)}>
            Go on <ChevronRight size={14} />
          </button>
        ) : null}
      </div>
      <i className="pages__read" style={{ transform: `scaleX(${read})` }} />
      <Dock>
        {room.toc.length ? (
          <Pop title="Chapters" label={<ListTree size={15} />}>
            {(close) =>
              room.toc.map((t, i) => (
                <Row key={i} on={t.name === name} onClick={() => (follow(t.to), close())}>
                  <span style={{ paddingLeft: t.deep * 12 }}>{t.name}</span>
                </Row>
              ))
            }
          </Pop>
        ) : null}
        <Tool title="Back (←)" onClick={() => turn(-1)}>
          <ChevronLeft size={16} />
        </Tool>
        <span className="vdock__say vdock__name">
          {name || `${at + 1} of ${room.chapters.length}`} · {Math.round(read * 100)}%
        </span>
        <Tool title="On (→ or Space)" onClick={() => turn(1)}>
          <ChevronRight size={16} />
        </Tool>
        <Sep />
        <Pop title="How it looks" label={<Type size={14} />}>
          {() => (
            <>
              <label className="vslide">
                Letters
                <input type="range" min={12} max={34} value={look.size} onChange={(e) => put({ size: Number(e.target.value) })} />
                <small>{look.size}</small>
              </label>
              <label className="vslide">
                Width
                <input type="range" min={380} max={1100} step={20} value={look.wide} onChange={(e) => put({ wide: Number(e.target.value) })} />
                <small>{look.wide}</small>
              </label>
              <hr />
              {(["book", "plain"] as const).map((f) => (
                <Row key={f} on={f === look.face} onClick={() => put({ face: f })}>
                  {f === "book" ? "Letters as in books" : "Plain letters"}
                </Row>
              ))}
              <hr />
              {(["night", "warm", "white"] as const).map((p) => (
                <Row key={p} on={p === look.paper} onClick={() => put({ paper: p })}>
                  {{ night: "Night", warm: "Warm paper", white: "White paper" }[p]}
                </Row>
              ))}
            </>
          )}
        </Pop>
        <Tool on={talking} title={talking ? "Stop" : "Read this chapter aloud"} onClick={() => (setTalking(!talking), speak(talking ? null : words(), () => setTalking(false)))}>
          <Volume2 size={15} />
        </Tool>
        <Tool title="Ask about it" onClick={() => askAbout(words(), "Sum this up in a few points:")}>
          <MessageCircleQuestion size={15} />
        </Tool>
      </Dock>
    </div>
  );
}
