// Reads PDFs and comics. Every page gets the size that suits it; you can
// scroll, turn page by page, or let it scroll by itself.

import "pdfjs-dist/web/pdf_viewer.css";
import { BookOpen, Brush, ChevronLeft, ChevronRight, Copy, Crop, Eraser, Feather, FilePlus2, FileStack, Highlighter, ImageDown, Maximize, MessageCircleQuestion, Moon, MousePointer2, Pause, PenLine, Play, Redo2, RotateCw, RulerDimensionLine, ScrollText, Search, Sun, Trash2, Type, Undo2, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { putPicture } from "@/board/store";
import { api } from "@/lib/backend";
import { setFull, showModule } from "@/overlay/controller";
import { useUi } from "@/store/ui";
import { askAbout, Dock, Pop, Row, Sep, speak, Tool, useKeys } from "../parts";
import { askPassword } from "../password";
import { dirty, docOf, replace, say, type Doc } from "../store";
import { LeafView } from "./Leaf";
import { layout, spotAt, yOf, type Mode, type Spot } from "./layout";
import { usePages, type Leaf, type PagesRoom, type PageTool, type Tint } from "./room";
import type { Links } from "./source";

const MODES: [Mode, string, string, typeof ScrollText][] = [
  ["comic", "Comic", "each page resizes itself, no gaps", ScrollText],
  ["pages", "Pages", "one under the other", FileStack],
  ["whole", "Whole page", "one at a time", Maximize],
  ["book", "Two pages", "like an open book", BookOpen],
  ["real", "Real sizes", "as the file has them", RulerDimensionLine],
];
const TOOLS: [PageTool, string, string, typeof PenLine][] = [
  ["read", "Read and select", "V", MousePointer2],
  ["mark", "Highlighter", "H", Highlighter],
  ["pen", "Pen", "P", PenLine],
  ["note", "Text", "T", Type],
  ["rub", "Take off what you drew", "E", Eraser],
  ["cut", "Cut something out", "C", Crop],
];
const COLORS = ["#ffd84a", "#7be495", "#7cc4ff", "#ff9ecb", "#8b5cf6", "#1d5fe0", "#16151c", "#e0312f"];
const TINTS: [Tint, string][] = [
  ["none", "As it is"],
  ["warm", "Warm, for the evening"],
  ["dark", "Dark paper"],
];
const AUTO = [0, 35, 70, 130, 220];

type Cut = Parameters<Parameters<typeof LeafView>[0]["onCut"]>[0];

export function PageView({ doc, room }: { doc: Doc; room: PagesRoom }) {
  const s = usePages(room, (x) => x);
  const { leaves, sizes, mode, zoom, rtl } = s;
  const scroller = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [range, setRange] = useState<[number, number]>([0, 2]);
  const [bubble, setBubble] = useState<{ x: number; y: number; text: string } | null>(null);
  const [cut, setCut] = useState<Cut | null>(null);
  const [talking, setTalking] = useState(false);
  const still = useRef<Spot | null>(s.spot);
  const full = useUi((u) => u.full);
  const slots = mode === "whole" || mode === "book";

  const laid = useMemo(() => layout(leaves.map((l) => room.sizeOf(l, sizes)), mode, zoom, Math.max(320, box.w), Math.max(200, box.h), rtl), [leaves, sizes, mode, zoom, rtl, box, room]);
  const now = useRef(laid);
  now.current = laid;

  useLayoutEffect(() => {
    const el = scroller.current!;
    const fit = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  // Sizes changed: you stay where you were.
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (!box.w) return;
    const spot = still.current ?? room.get().spot;
    const eye = slots ? 0 : el.clientHeight * 0.25;
    const p = laid.places[spot.page];
    el.scrollTop = slots && p ? Math.floor(p.top / 1) - (box.h - p.h > 16 ? (box.h - p.h) / 2 : 8) : Math.max(0, yOf(laid.places, spot) - (spot.page || spot.part ? eye : 0));
    if (laid.width > box.w) el.scrollLeft = (laid.width - box.w) / 2;
    look();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [laid]);

  const look = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const { places } = now.current;
    const y = el.scrollTop;
    const spot = spotAt(places, y + (y < 4 ? 0 : el.clientHeight * 0.25));
    still.current = spot;
    let [a, b] = [spot.page, spot.page];
    while (a > 0 && places[a - 1].top + places[a - 1].h > y - el.clientHeight * 0.8) a--;
    while (b < places.length - 1 && places[b + 1].top < y + el.clientHeight * 2.4) b++;
    setRange((r) => (r[0] === a && r[1] === b ? r : [a, b]));
    const old = room.get().spot;
    if (old.page !== spot.page || Math.abs(old.part - spot.part) > 0.01) room.at(spot);
  }, [room]);

  const go = useCallback(
    (page: number, y = 0, smooth = false) => {
      const el = scroller.current!;
      const p = now.current.places[Math.max(0, Math.min(page, now.current.places.length - 1))];
      if (!p) return;
      const slot = room.get().mode === "whole" || room.get().mode === "book";
      const top = slot ? p.top - Math.max(8, (el.clientHeight - p.h) / 2) : p.top + y * p.k - (y ? 60 : 0);
      el.scrollTo({ top, behavior: smooth ? "smooth" : "instant" });
    },
    [room],
  );

  /** The next slot, or most of a screen on. */
  const turn = useCallback(
    (by: number) => {
      const el = scroller.current!;
      if (!slots) return el.scrollBy({ top: by * el.clientHeight * 0.88, behavior: "smooth" });
      const { places } = now.current;
      const here = places[room.get().spot.page];
      let n = room.get().spot.page;
      while (places[n] && Math.abs(places[n].top - here.top) < el.clientHeight / 2) n += by;
      if (places[n]) go(n, 0, true);
      else if (by > 0) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    },
    [slots, room, go],
  );

  const zoomTo = useCallback(
    (to: number, at?: { x: number; y: number }) => {
      const el = scroller.current!;
      const z = Math.max(0.3, Math.min(6, to));
      if (at) {
        // What's under the cursor stays there.
        const spot = spotAt(now.current.places, el.scrollTop + at.y);
        const eye = el.clientHeight * 0.25;
        still.current = spot;
        room.set({ zoom: z });
        requestAnimationFrame(() => {
          el.scrollTop += eye - at.y;
        });
      } else room.set({ zoom: z });
      room.keep();
    },
    [room],
  );

  useEffect(() => {
    const el = scroller.current!;
    let rested = 0;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const b = el.getBoundingClientRect();
        zoomTo(room.get().zoom * Math.exp(-e.deltaY / 500), { x: e.clientX - b.left, y: e.clientY - b.top });
      } else if (slots && room.get().zoom <= 1) {
        e.preventDefault();
        if (performance.now() < rested || Math.abs(e.deltaY) < 8) return;
        rested = performance.now() + 320;
        turn(e.deltaY > 0 ? 1 : -1);
      }
      if (room.get().auto && Math.abs(e.deltaY) > 60) room.set({ auto: 0 });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [room, slots, turn, zoomTo]);

  // Scrolls by itself.
  useEffect(() => {
    if (!s.auto) return;
    const el = scroller.current!;
    let raf = 0;
    let y = el.scrollTop;
    let last = performance.now();
    const step = (t: number) => {
      const dt = Math.min(60, t - last);
      last = t;
      // You moved it: go on from there.
      if (Math.abs(el.scrollTop - y) > 3) y = el.scrollTop;
      y += (s.auto * dt) / 1000;
      el.scrollTop = y;
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) return room.set({ auto: 0 });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [s.auto, room]);

  useEffect(() => {
    api.fileNext(doc.info.id, 1, true).then((next) => room.set({ next })).catch(() => {});
    // Its first page, for the shelf.
    if (!room.covered) {
      room.covered = true;
      window.setTimeout(async () => {
        try {
          const first = room.sources[0].first;
          const c = await room.sources[0].draw(0, 220 / first.w, 0);
          const small = document.createElement("canvas");
          small.width = 220;
          small.height = Math.min(320, c.height);
          small.getContext("2d")!.drawImage(c, 0, 0);
          room.remember(small.toDataURL("image/jpeg", 0.72));
        } catch {
          /* no cover then */
        }
      }, 700);
    }
    return () => {
      room.set({ auto: 0 });
      room.remember();
      speak(null);
    };
  }, [doc.info.id, room]);

  const links = useMemo<Links>(
    () => ({
      go: (page, y) => {
        const i = room.get().leaves.findIndex((l) => l.from === 0 && l.page === page);
        if (i >= 0) go(i, y, false);
      },
      out: (url) => {
        api.siteOpen(url).then((p) => { useUi.setState({ tab: { page: p.key } }); showModule("apps"); }).catch((e) => say(String(e)));
      },
      changed: () => dirty(room.key),
    }),
    [room, go],
  );

  // ───── what's selected ─────
  const selection = () => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!scroller.current?.contains(r.commonAncestorContainer)) return null;
    const text = sel.toString().trim();
    return text ? { r, text } : null;
  };
  const selected = () => {
    if (room.get().tool !== "read") return;
    const x = selection();
    if (!x) return setBubble(null);
    const b = x.r.getBoundingClientRect();
    const h = scroller.current!.parentElement!.getBoundingClientRect();
    setBubble({ x: Math.max(150, Math.min(h.width - 150, b.left + b.width / 2 - h.left)), y: Math.max(8, b.top - h.top - 44), text: x.text });
  };
  const highlight = (color: string) => {
    const x = selection();
    if (!x) return;
    const rects = [...x.r.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
    for (const el of scroller.current!.querySelectorAll<HTMLElement>(".leaf")) {
      const key = Number(el.dataset.leaf);
      const i = room.get().leaves.findIndex((l) => l.key === key);
      const leaf = room.get().leaves[i];
      const p = now.current.places[i];
      const b = el.getBoundingClientRect();
      if (!leaf || leaf.rot) continue;
      const mine = rects.filter((r) => r.top + r.height / 2 > b.top && r.top + r.height / 2 < b.bottom).map((r) => [(r.left - b.left) / p.k, (r.top - b.top) / p.k, r.width / p.k, r.height / p.k] as [number, number, number, number]);
      // The browser gives some pieces twice.
      const once = mine.filter((r, n) => !mine.some((o, m) => m !== n && (m < n || o[2] * o[3] > r[2] * r[3] + 0.5) && r[0] >= o[0] - 0.5 && r[1] >= o[1] - 1 && r[0] + r[2] <= o[0] + o[2] + 0.5 && r[1] + r[3] <= o[1] + o[3] + 1));
      if (once.length) room.note(key, { t: "mark", id: room.id(), color, rects: once });
    }
    window.getSelection()?.removeAllRanges();
    setBubble(null);
  };

  // ───── finding ─────
  const find = s.find;
  const paintHits = useCallback(() => {
    const H = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    if (!H) return;
    H.delete("ash-find");
    H.delete("ash-found");
    const f = room.get().find;
    const q = f?.text.trim().toLowerCase();
    if (!q || !f) return;
    const [all, one]: Range[][] = [[], []];
    for (const el of scroller.current?.querySelectorAll<HTMLElement>(".leaf") ?? []) {
      const i = room.get().leaves.findIndex((l) => l.key === Number(el.dataset.leaf));
      const layer = el.querySelector(".textLayer");
      if (!layer) continue;
      let text = "";
      const parts: { node: Text; from: number }[] = [];
      const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
      while (walk.nextNode()) {
        const n = walk.currentNode;
        if (n instanceof Text) {
          parts.push({ node: n, from: text.length });
          text += n.data;
        } else if ((n as Element).tagName === "BR") text += " ";
      }
      text = text.toLowerCase();
      const spot = (p: number, end: boolean) => {
        const x = parts.filter((y) => (end ? y.from < p : y.from <= p)).pop();
        return x && ([x.node, Math.min(p - x.from, x.node.length)] as [Node, number]);
      };
      for (let n = 0, p = text.indexOf(q); p >= 0; p = text.indexOf(q, p + q.length), n++) {
        const [a, b] = [spot(p, false), spot(p + q.length, true)];
        if (!a || !b) continue;
        const r = new Range();
        r.setStart(...a);
        r.setEnd(...b);
        const it = f.hits[f.at];
        (it && it.leaf === i && it.n === n ? one : all).push(r);
      }
    }
    const HL = (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
    H.set("ash-find", new HL(...all));
    H.set("ash-found", new HL(...one));
    const r = one[0]?.getBoundingClientRect();
    const h = scroller.current!.getBoundingClientRect();
    if (r && sought.current !== `${f.text}|${f.at}`) {
      sought.current = `${f.text}|${f.at}`;
      if (r.top < h.top + 50 || r.bottom > h.bottom - 90) scroller.current!.scrollBy({ top: r.top - h.top - h.height * 0.35 });
    }
  }, [room]);
  const sought = useRef("");
  useEffect(() => {
    const h = find?.hits[find.at];
    if (h && (h.leaf < range[0] || h.leaf > range[1])) go(h.leaf);
    paintHits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find?.text, find?.at, find?.hits.length]);
  useEffect(() => {
    const el = scroller.current!;
    el.addEventListener("dressed", paintHits);
    return () => el.removeEventListener("dressed", paintHits);
  }, [paintHits]);

  const talk = async () => {
    if (talking) {
      speak(null);
      return setTalking(false);
    }
    const x = selection();
    let text = x?.text ?? "";
    if (!text) {
      const from = room.get().spot.page;
      for (const l of leaves.slice(from, from + 12)) text += `${(await room.sources[l.from].text?.(l.page).catch(() => "")) ?? ""}\n`;
    }
    if (!text.trim()) return say("There are no letters on these pages to read aloud.");
    setTalking(true);
    speak(text, () => setTalking(false));
  };

  const next = async () => {
    const n = await api.fileNext(doc.info.id, 1, false).catch((e) => (say(String(e)), null));
    if (n) replace(doc.key, n);
  };

  const picture = async (c: { leaf: Leaf; box?: [number, number, number, number] }) => {
    const size = room.sizeOf(c.leaf);
    const [x, y, w, h] = c.box ?? [0, 0, size.w, size.h];
    const k = Math.min(4, 1800 / Math.max(w, h));
    const all = await room.sources[c.leaf.from].draw(c.leaf.page, Math.min(k, Math.sqrt(4e7 / (size.w * size.h))), c.leaf.rot);
    const f = all.width / size.w;
    const out = document.createElement("canvas");
    out.width = Math.round(w * f);
    out.height = Math.round(h * f);
    out.getContext("2d")!.drawImage(all, -x * f, -y * f);
    return out;
  };
  const toBoard = async (c: Parameters<typeof picture>[0]) => {
    const p = await picture(c);
    await putPicture(p.toDataURL("image/jpeg", 0.9), p.width, p.height, true);
    showModule("board");
  };
  const png = async (c: Parameters<typeof picture>[0]) => {
    const p = await picture(c);
    return new Promise<Blob>((r) => p.toBlob((b) => r(b!), "image/png"));
  };

  useKeys((e, k) => {
    if (e.ctrlKey || e.metaKey) {
      if (k === "f") return room.set({ find: find ?? { text: "", hits: [], at: -1, busy: false } }), true;
      if (k === "z") return room.undo(e.shiftKey), true;
      if (k === "y") return room.undo(true), true;
      if (k === "=" || k === "+") return zoomTo(zoom * 1.15), true;
      if (k === "-") return zoomTo(zoom / 1.15), true;
      if (k === "0") return zoomTo(1), true;
      return false;
    }
    if (k === "escape") {
      if (cut) return setCut(null), true;
      if (bubble) return window.getSelection()?.removeAllRanges(), setBubble(null), true;
      if (find) return room.set({ find: null }), true;
      if (s.tool !== "read") return room.set({ tool: "read" }), true;
      if (s.auto) return room.set({ auto: 0 }), true;
      return false;
    }
    if (k === " " && !slots) return room.set({ auto: s.auto ? 0 : (lastAuto.current ||= 70) }), true;
    if (k === "arrowdown") return slots ? turn(1) : scroller.current!.scrollBy({ top: 120, behavior: "smooth" }), true;
    if (k === "arrowup") return slots ? turn(-1) : scroller.current!.scrollBy({ top: -120, behavior: "smooth" }), true;
    if (k === "pagedown" || k === " ") return turn(1), true;
    if (k === "pageup") return turn(-1), true;
    if (k === "arrowright" || k === "arrowleft") return turn((k === "arrowright") !== (rtl && slots) ? 1 : -1), true;
    if (k === "home") return go(0), true;
    if (k === "end") return go(leaves.length - 1), true;
    if (k === "n" && s.next) return next(), true;
    if (k === "s") return room.set({ side: !s.side }), true;
    if (k === "delete" && s.picked.length) return room.drop(), true;
    const t = TOOLS.find((x) => x[2].toLowerCase() === k);
    if (t) return room.set({ tool: t[0] }), true;
    return /^[a-z0-9]$/.test(k);
  });
  const lastAuto = useRef(0);
  const read = (s.spot.page + s.spot.part) / Math.max(1, leaves.length - 0.3);
  const ModeIcon = MODES.find((m) => m[0] === mode)![3];

  return (
    <div className={`pages tint--${s.tint} pages--${mode}`}>
      {s.side ? <Side room={room} go={(i) => go(i)} /> : null}
      <div className="pages__room">
        <div className="pages__scroll no-slide" ref={scroller} onScroll={look} onPointerUp={() => window.setTimeout(selected)} onPointerDown={() => (setBubble(null), setCut(null))} tabIndex={-1}>
          {/* clientWidth is rounded: on a 125 % screen a width in pixels could stick out by a hair. */}
          <div className="pages__long" style={{ height: laid.height + 92, width: laid.width > box.w ? laid.width : "100%" }}>
            {leaves.slice(range[0], range[1] + 1).map((l, i) => {
              const n = range[0] + i;
              return laid.places[n] ? <LeafView key={l.key} room={room} leaf={l} place={laid.places[n]} size={room.sizeOf(l, sizes)} near={Math.abs(n - s.spot.page)} links={links} onCut={setCut} /> : null;
            })}
            <div className="pages__end" style={{ top: laid.height }}>
              {s.next ? (
                <button onClick={next} title="N">
                  <small>Next</small>
                  <b>{s.next.name.replace(/\.[^.]*$/, "")}</b>
                  <ChevronRight size={16} />
                </button>
              ) : (
                <span>The end</span>
              )}
            </div>
          </div>
        </div>
        <i className="pages__read" style={{ transform: `scaleX(${Math.min(1, read)})` }} />
        {find ? (
          <div className="pages__find">
            <Search size={13} />
            <input
              autoFocus
              placeholder="Find in it"
              value={find.text}
              onChange={(e) => {
                const text = e.target.value;
                room.set({ find: { ...find, text } });
                window.clearTimeout(typing.current);
                typing.current = window.setTimeout(() => room.find(text), 220);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") room.step(e.shiftKey ? -1 : 1);
                if (e.key === "Escape") room.set({ find: null });
              }}
            />
            <small>{find.text.trim() ? (find.hits.length ? `${find.at + 1} of ${find.hits.length}${find.busy ? "…" : ""}` : find.busy ? "…" : "nothing") : ""}</small>
            <button onClick={() => room.step(-1)} title="The one before">
              <ChevronLeft size={14} />
            </button>
            <button onClick={() => room.step(1)} title="The next (Enter)">
              <ChevronRight size={14} />
            </button>
            <button onClick={() => room.set({ find: null })} title="Close">
              <X size={13} />
            </button>
          </div>
        ) : null}
        {bubble ? (
          <div className="bubble" style={{ left: bubble.x, top: bubble.y }}>
            {COLORS.slice(0, 4).map((c) => (
              <button key={c} className="bubble__c" style={{ background: c }} title="Highlight" onClick={() => highlight(c)} />
            ))}
            <Sep />
            <button title="Copy" onClick={() => (navigator.clipboard.writeText(bubble.text), setBubble(null))}>
              <Copy size={13} />
            </button>
            <button title="Ask about it" onClick={() => askAbout(bubble.text)}>
              <MessageCircleQuestion size={14} /> Ask
            </button>
            <button title="Read it aloud" onClick={() => (speak(bubble.text), setBubble(null))}>
              <Volume2 size={14} />
            </button>
          </div>
        ) : null}
        {cut ? <CutBar cut={cut} host={scroller.current!.parentElement!} onBoard={() => toBoard(cut)} onCopy={async () => (await navigator.clipboard.write([new ClipboardItem({ "image/png": png(cut) })]), say("Copied"), setCut(null))} onSave={async () => (await api.saveFile(`${doc.info.name.replace(/\.[^.]*$/, "")} cut.png`, new Uint8Array(await (await png(cut)).arrayBuffer())), setCut(null))} /> : null}
        <Dock busy={s.tool !== "read"}>
          <Tool on={s.side} title="All pages (S)" onClick={() => room.set({ side: !s.side })}>
            <FileStack size={15} />
          </Tool>
          <PageNumber room={room} go={go} />
          <Sep />
          <Pop title="How it's shown" label={<ModeIcon size={15} />}>
            {(close) => (
              <>
                {MODES.map(([m, name, hint, Icon]) => (
                  <Row key={m} on={m === mode} icon={<Icon size={14} />} hint={hint} onClick={() => (room.set({ mode: m, zoom: 1 }), room.keep(), close())}>
                    {name}
                  </Row>
                ))}
                {mode === "book" ? (
                  <Row on={rtl} icon={<ChevronLeft size={14} />} hint="for manga" onClick={() => (room.set({ rtl: !rtl }), room.keep(), close())}>
                    Right to left
                  </Row>
                ) : null}
                <hr />
                {TINTS.map(([t, name]) => (
                  <Row key={t} on={t === s.tint} icon={t === "dark" ? <Moon size={14} /> : <Sun size={14} />} onClick={() => (room.set({ tint: t }), room.keep(), close())}>
                    {name}
                  </Row>
                ))}
              </>
            )}
          </Pop>
          <Tool title="Smaller (Ctrl −)" onClick={() => zoomTo(zoom / 1.15)}>
            −
          </Tool>
          <Tool title="Back to 100% (Ctrl 0)" wide onClick={() => zoomTo(1)}>
            {Math.round(zoom * 100)}%
          </Tool>
          <Tool title="Larger (Ctrl +)" onClick={() => zoomTo(zoom * 1.15)}>
            +
          </Tool>
          {slots ? null : (
            <Tool on={!!s.auto} title={s.auto ? "Stop scrolling (Space)" : "Scroll by itself (Space). Click again for faster."} wide={!!s.auto} onClick={() => {
              const n = AUTO[(AUTO.indexOf(s.auto) + 1) % AUTO.length];
              if (n) lastAuto.current = n;
              room.set({ auto: n });
            }}>
              {s.auto ? <Pause size={14} /> : <Play size={14} />}
              {s.auto ? `${AUTO.indexOf(s.auto)}×` : null}
            </Tool>
          )}
          <Sep />
          {TOOLS.map(([t, name, key, Icon]) => (
            <Tool key={t} on={t === s.tool} title={`${name} (${key})`} onClick={() => room.set({ tool: t })}>
              <Icon size={15} />
            </Tool>
          ))}
          {["pen", "mark", "note"].includes(s.tool) ? (
            <span className="vdock__colors">
              {COLORS.map((c) => (
                <button key={c} className={c === s.color ? "is-on" : ""} style={{ background: c }} title="Colour" onClick={() => room.set({ color: c })} />
              ))}
              {s.tool === "pen" ? [2, 3, 6].map((n) => (
                <button key={n} className={`is-size${n === s.size ? " is-on" : ""}`} title="Width" onClick={() => room.set({ size: n })}>
                  <i style={{ width: n * 1.6 + 1, height: n * 1.6 + 1 }} />
                </button>
              )) : null}
            </span>
          ) : null}
          {room.canUndo || room.canRedo ? (
            <>
              <Tool title="Undo (Ctrl Z)" disabled={!room.canUndo} onClick={() => room.undo()}>
                <Undo2 size={14} />
              </Tool>
              <Tool title="Redo (Ctrl Y)" disabled={!room.canRedo} onClick={() => room.undo(true)}>
                <Redo2 size={14} />
              </Tool>
            </>
          ) : null}
          <Sep />
          <Pop title="More" label={<Feather size={14} />}>
            {(close) => (
              <>
                {room.sources[0].text ? (
                  <>
                    <Row icon={<Search size={14} />} hint="Ctrl F" onClick={() => (room.set({ find: { text: "", hits: [], at: -1, busy: false } }), close())}>
                      Find
                    </Row>
                    <Row on={talking} icon={<Volume2 size={14} />} onClick={() => (talk(), close())}>
                      {talking ? "Stop reading aloud" : "Read aloud from here"}
                    </Row>
                    <Row icon={<MessageCircleQuestion size={14} />} onClick={async () => {
                      const l = leaves[s.spot.page];
                      const t = (await room.sources[l.from].text!(l.page)) || "";
                      if (t.trim()) askAbout(t, "Sum this page up in a few points:");
                      else say("There are no letters on this page (it's a picture).");
                      close();
                    }}>
                      Sum up this page
                    </Row>
                  </>
                ) : null}
                <Row icon={<Brush size={14} />} onClick={() => (toBoard({ leaf: leaves[s.spot.page] }), close())}>
                  Page to the Artboard
                </Row>
                <Row icon={<ImageDown size={14} />} onClick={async () => (close(), await api.saveFile(`${doc.info.name.replace(/\.[^.]*$/, "")} ${s.spot.page + 1}.png`, new Uint8Array(await (await png({ leaf: leaves[s.spot.page] })).arrayBuffer())))}>
                  Page as an image…
                </Row>
                {full ? null : (
                  <Row icon={<Maximize size={14} />} onClick={() => (setFull(true), close())}>
                    Read on the whole screen
                  </Row>
                )}
              </>
            )}
          </Pop>
        </Dock>
      </div>
    </div>
  );
}

const typing = { current: 0 };

function PageNumber({ room, go }: { room: PagesRoom; go: (page: number) => void }) {
  const page = usePages(room, (s) => s.spot.page);
  const all = usePages(room, (s) => s.leaves.length);
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="vdock__page">
      <input
        aria-label="Page"
        value={text ?? page + 1}
        style={{ width: `${Math.max(1, String(all).length) + 1.2}ch` }}
        onFocus={(e) => (setText(String(page + 1)), e.target.select())}
        onChange={(e) => setText(e.target.value.replace(/\D/g, ""))}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            if (text) go(Math.min(all, Math.max(1, Number(text))) - 1);
            e.currentTarget.blur();
          } else if (e.key === "Escape") e.currentTarget.blur();
        }}
      />
      / {all}
    </span>
  );
}

function CutBar({ cut, host, onBoard, onCopy, onSave }: { cut: Cut; host: HTMLElement; onBoard: () => void; onCopy: () => void; onSave: () => void }) {
  const h = host.getBoundingClientRect();
  const [x, y] = [cut.at.left - h.left, cut.at.top - h.top];
  return (
    <>
      <i className="cutout" style={{ left: x, top: y, width: cut.at.width, height: cut.at.height }} />
      <div className="bubble" style={{ left: Math.max(130, Math.min(h.width - 130, x + cut.at.width / 2)), top: Math.max(8, y - 42) }}>
        <button onClick={onCopy}>
          <Copy size={13} /> Copy
        </button>
        <button onClick={onBoard}>
          <Brush size={13} /> Artboard
        </button>
        <button onClick={onSave}>
          <ImageDown size={13} /> Save
        </button>
      </div>
    </>
  );
}

/** All pages, small: pick, move, turn, throw away, add. */
function Side({ room, go }: { room: PagesRoom; go: (i: number) => void }) {
  const leaves = usePages(room, (s) => s.leaves);
  const picked = usePages(room, (s) => s.picked);
  const page = usePages(room, (s) => s.spot.page);
  const list = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const drag = useRef<number[] | null>(null);
  const can = !!room.save;
  useEffect(() => {
    list.current?.children[page]?.scrollIntoView({ block: "nearest" });
  }, [page]);
  const pick = (l: Leaf, i: number, e: React.MouseEvent) => {
    if (e.shiftKey && picked.length) {
      const a = leaves.findIndex((x) => x.key === picked[picked.length - 1]);
      room.set({ picked: [...new Set([...picked, ...leaves.slice(Math.min(a, i), Math.max(a, i) + 1).map((x) => x.key)])] });
    } else if (e.ctrlKey || e.metaKey) room.set({ picked: picked.includes(l.key) ? picked.filter((k) => k !== l.key) : [...picked, l.key] });
    else {
      room.set({ picked: picked.length ? [] : picked });
      go(i);
    }
  };
  const add = async () => {
    for (const f of await api.filesPick()) {
      if (!["pdf", "cbz", "cbr", "cb7", "zip"].includes(f.ext)) say("Only the pages of PDFs and comics can be added.");
      else await room.add(f, (again) => askPassword(f.name, again)).catch((e) => say(String(e instanceof Error ? e.message : e)));
    }
  };
  return (
    <aside className="vside">
      <div className="vside__list" ref={list}>
        {leaves.map((l, i) => (
          <button
            key={l.key}
            className={`vthumb${i === page ? " is-on" : ""}${picked.includes(l.key) ? " is-picked" : ""}${over === l.key ? " is-over" : ""}`}
            title="Ctrl+click to pick several"
            draggable={can}
            onDragStart={() => (drag.current = picked.includes(l.key) ? picked : [l.key])}
            onDragOver={(e) => (e.preventDefault(), setOver(l.key))}
            onDragEnd={() => (setOver(null), (drag.current = null))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              if (drag.current && !drag.current.includes(l.key)) room.move(drag.current, l.key);
            }}
            onClick={(e) => pick(l, i, e)}
          >
            <Thumb room={room} leaf={l} />
            <small>{i + 1}</small>
          </button>
        ))}
      </div>
      {can ? (
        <div className="vside__do">
          <button title={picked.length ? "Turn the picked pages" : "Turn this page"} onClick={() => room.turn(90)}>
            <RotateCw size={13} />
          </button>
          <button title={picked.length ? "Take the picked pages out" : "Take this page out"} disabled={leaves.length < 2 || picked.length === leaves.length} onClick={() => room.drop()}>
            <Trash2 size={13} />
          </button>
          <button title="Add pages of another file here" onClick={add}>
            <FilePlus2 size={13} />
          </button>
          <button title={picked.length ? "Save the picked pages as a PDF of their own" : "Save this page as a PDF of its own"} onClick={async () => (await import("./save")).exportPdf(room, docInfo(room), room.chosen()).then((n) => n && say(`Saved: ${n}`)).catch((e) => say(String(e)))}>
            <ImageDown size={13} />
          </button>
        </div>
      ) : null}
    </aside>
  );
}

const docInfo = (room: PagesRoom) => docOf(room.key)!.info;

const thumbs = new WeakMap<object, Map<string, string>>();

function Thumb({ room, leaf }: { room: PagesRoom; leaf: Leaf }) {
  const src = room.sources[leaf.from];
  const mine = thumbs.get(src) ?? thumbs.set(src, new Map()).get(src)!;
  const key = `${leaf.page}|${leaf.rot}`;
  const [url, setUrl] = useState(mine.get(key) ?? "");
  const ref = useRef<HTMLSpanElement>(null);
  const size = room.sizeOf(leaf);
  useEffect(() => {
    if (mine.has(key)) return setUrl(mine.get(key)!);
    const off = new AbortController();
    const o = new IntersectionObserver(
      (e) => {
        if (!e.some((x) => x.isIntersecting)) return;
        o.disconnect();
        src
          .draw(leaf.page, 200 / Math.max(size.w, size.h / 1.6), leaf.rot, off.signal)
          .then((c) => {
            const u = c.toDataURL("image/jpeg", 0.7);
            mine.set(key, u);
            setUrl(u);
          })
          .catch(() => {});
      },
      { rootMargin: "200px" },
    );
    o.observe(ref.current!);
    return () => {
      off.abort();
      o.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, src]);
  return (
    <span ref={ref} style={{ aspectRatio: `${size.w} / ${size.h}` }}>
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </span>
  );
}


