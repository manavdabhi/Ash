// The typewriter. Ash itself is the typer: it rides the rail under the line
// being written, lights the page with its eyes and looks at every letter it
// strikes. What you write saves itself, together with your notes.

import { ChevronDown, Copy, FileDown, FilePlus2, FileText, Lightbulb, LightbulbOff, Maximize2, Minimize2, Share, Trash2, Volume2, VolumeX } from "lucide-react";
import { animate, AnimatePresence, motion, useMotionValue } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from "react";
import type { Note } from "@/bindings/Note";
import { api } from "@/lib/backend";
import { ago } from "@/lib/format";
import { indexAt, rowAt, wrap, type Row } from "@/lib/paper";
import { blurIn, typing } from "@/lib/springs";
import { typer } from "@/lib/typer";
import { strike, type Stroke } from "@/lib/typesound";
import { collapse, setFull } from "@/overlay/controller";
import { cardSize, PAD } from "@/overlay/layout";
import { typed } from "@/personality/director";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";
import { noteTitle, useNotes } from "./useNotes";

const MAX = 20_000;
const HEAD = 34;
/** From the page's bottom edge: the rail, and the foot of the line being written. */
const RAIL = 24;
const FOOT = 46;
const SIDE = 34;

const PAPERS = [
  { id: "night", name: "Night" },
  { id: "violet", name: "Violet" },
  { id: "paper", name: "Paper" },
] as const;
type Paper = (typeof PAPERS)[number]["id"];

/** Small choices of this card, remembered in the window's own storage. */
function useRemembered<T extends string>(key: string, first: T): [T, (v: T) => void] {
  const [v, set] = useState<T>(() => (localStorage.getItem(key) as T | null) ?? first);
  return [
    v,
    (n) => {
      localStorage.setItem(key, n);
      set(n);
    },
  ];
}

/** Measures in the page's own type. Plain letters all have the same width. */
function useMeasure(px: number) {
  const [loaded, setLoaded] = useState(() => document.fonts.check(`${px}px "Courier Prime"`));
  useEffect(() => {
    if (!loaded) document.fonts.load(`${px}px "Courier Prime"`).finally(() => setLoaded(true));
  }, [loaded, px]);
  return useMemo(() => {
    void loaded;
    const g = document.createElement("canvas").getContext("2d")!;
    g.font = `400 ${px}px "Courier Prime", "Courier New", monospace`;
    const one = g.measureText("m").width;
    return (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s.length * one : g.measureText(s).width);
  }, [px, loaded]);
}

interface LineProps {
  text: string;
  row: Row;
  y: number;
  from: number;
  to: number;
  measure: (s: string) => number;
  /** The letter just struck, to let it land. */
  fresh: number | null;
}

function Line({ text, row, y, from, to, measure, fresh }: LineProps) {
  const s = text.slice(row.start, row.end);
  const a = Math.max(from, row.start);
  const b = Math.min(to, row.end);
  const x = (i: number) => measure(text.slice(row.start, i));
  const lit = fresh !== null && fresh >= row.start && fresh < row.end ? fresh - row.start : -1;
  return (
    <div className="page__line" style={{ transform: `translateY(${y}px)` }}>
      {b > a ? <i className="page__sel" style={{ left: x(a), width: x(b) - x(a) }} /> : null}
      {lit >= 0 ? (
        <>
          {s.slice(0, lit)}
          <span key={fresh} className="page__fresh">
            {s[lit]}
          </span>
          {s.slice(lit + 1)}
        </>
      ) : (
        s || "\u200b"
      )}
    </div>
  );
}

export function TypeCard() {
  const full = useUi((s) => s.full);
  const win = useUi((s) => s.win);
  const scale = useData((s) => s.settings?.appearance.pillScale ?? 1);
  const card = cardSize("type", { win, scale, full });
  const [paper, setPaper] = useRemembered<Paper>("ash.type.paper", "night");
  const [sound, setSound] = useRemembered<"on" | "off">("ash.type.sound", "on");
  const [light, setLight] = useRemembered<"on" | "off">("ash.type.light", "on");
  const [menu, setMenu] = useState<"sheets" | "share" | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  const remembered = Number(localStorage.getItem("ash.type.sheet") ?? 0);
  const { notes, open, opened, type, pick, remove } = useNotes((all) => all.find((n) => n.id === remembered) ?? null);
  const text = open?.text ?? "";
  useEffect(() => {
    if (open?.id) localStorage.setItem("ash.type.sheet", String(open.id));
  }, [open?.id]);

  // ── the page
  const px = full ? 22 : 15.5;
  const step = Math.round(px * 1.62);
  const sheet = { w: card.w - 36, h: card.h - PAD * 2 - HEAD };
  const column = Math.min(sheet.w - SIDE * 2, px * 46);
  const left = (sheet.w - column) / 2;
  const measure = useMeasure(px);
  const rows = useMemo(() => wrap(text, column, measure), [text, column, measure]);

  const area = useRef<HTMLTextAreaElement>(null);
  const beam = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<[number, number]>([0, 0]);
  const [fresh, setFresh] = useState<number | null>(null);
  /** Rows scrolled back to read; typing returns to the line. */
  const [back, setBack] = useState(0);
  const caret = Math.min(sel[1], text.length);
  const at = rowAt(rows, caret);
  const caretX = Math.min(column, measure(text.slice(rows[at].start, caret)));

  // Another sheet: write on at its end.
  useLayoutEffect(() => {
    const end = open?.text.length ?? 0;
    area.current?.setSelectionRange(end, end);
    setSel([end, end]);
    setBack(0);
    setFresh(null);
    // Not when a new sheet gets its number.
  }, [opened]);

  useEffect(() => {
    if (notes) area.current?.focus({ preventScroll: true });
  }, [notes === null, full]);

  // ── Ash rides along
  const rideX = useMotionValue(left + caretX);
  useLayoutEffect(() => {
    const x = left + caretX;
    animate(rideX, x, typing);
    typer.x.set(18 + x - card.w / 2);
    typer.y.set(PAD + HEAD + sheet.h - RAIL);
    typer.size.set(full ? 0.94 : 0.74);
  }, [left, caretX, card.w, sheet.h, full, rideX]);

  const play = (s: Stroke) => {
    if (sound === "on") strike(s);
    typed(s);
    if (light === "on" && s !== "back") beam.current?.animate([{ opacity: 1 }, { opacity: 0.8 }], { duration: 240, easing: "ease-out" });
  };

  const change = (next: string, pos: number) => {
    const grew = next.length - text.length;
    const last = next[pos - 1];
    if (grew === 1 && last === "\n") play("return");
    else if (grew === 1 && last === " ") play("space");
    else if (grew > 0) play("key");
    else play("back");
    // The bell, a few letters before the margin.
    if (grew === 1) {
      const before = measure(text.slice(rows[at].start, caret));
      const warn = column - px * 3.6;
      if (before < warn && before + px * 0.62 >= warn) window.setTimeout(() => sound === "on" && strike("bell"), 70);
    }
    setFresh(grew === 1 && last !== "\n" && last !== " " ? pos - 1 : null);
    setBack(0);
    type(next);
    setSel([pos, pos]);
  };

  const sync = () => {
    const el = area.current;
    if (el) setSel([el.selectionStart, el.selectionEnd]);
  };

  const place = (index: number, keep = false) => {
    const el = area.current;
    if (!el) return;
    if (keep) el.setSelectionRange(Math.min(sel[0], index), Math.max(sel[0], index));
    else el.setSelectionRange(index, index);
    setBack(0);
    sync();
  };

  const key = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      if (menu) setMenu(null);
      else if (full) setFull(false);
      else collapse();
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !e.ctrlKey && !e.shiftKey) {
      // By the lines on the page, not the hidden field's.
      e.preventDefault();
      const to = at + (e.key === "ArrowUp" ? -1 : 1);
      if (to < 0) place(0);
      else if (to >= rows.length) place(text.length);
      else place(Math.min(indexAt(text, rows[to], caretX, measure), rows[to + 1]?.start === rows[to].end ? rows[to].end - 1 : rows[to].end));
    } else if (e.key === "F11") {
      e.preventDefault();
      setFull(!full);
    } else if (e.ctrlKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
    }
  };

  // ── pointing at the page
  const pageRef = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const under = (e: PointerEvent) => {
    const b = pageRef.current!.getBoundingClientRect();
    const x = (e.clientX - b.left) / scale - left;
    const y = (e.clientY - b.top) / scale;
    const r = Math.max(0, Math.min(rows.length - 1, at - back + Math.floor((y - (sheet.h - FOOT - step)) / step)));
    const wrapped = rows[r + 1]?.start === rows[r].end && rows[r].end > rows[r].start;
    return Math.min(indexAt(text, rows[r], x, measure), wrapped ? rows[r].end - 1 : rows[r].end);
  };
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setMenu(null);
    area.current?.focus({ preventScroll: true });
    const i = under(e);
    from.current = i;
    place(i);
    setBack(back);
    pageRef.current?.setPointerCapture(e.pointerId);
  };
  const drag = (e: PointerEvent) => {
    if (from.current === null) return;
    const i = under(e);
    area.current?.setSelectionRange(Math.min(from.current, i), Math.max(from.current, i));
    sync();
  };
  const acc = useRef(0);
  const wheel = (e: WheelEvent) => {
    if (e.shiftKey) return;
    acc.current += e.deltaY;
    const n = Math.trunc(acc.current / 33);
    if (!n) return;
    acc.current -= n * 33;
    setBack((b) => Math.max(at - rows.length + 1, Math.min(at, b - n)));
  };

  const say = (s: string) => {
    setSaid(s);
    window.setTimeout(() => setSaid(null), 1500);
  };
  const copy = () => api.copyText(text).then((ok) => ok && say("Copied"));
  // Its window takes the keyboard; the card waits for it.
  const save = () => {
    const pinned = useUi.getState().pinned;
    api.setPinned(true).catch(() => {});
    api
      .saveText(noteTitle(text, "Sheet"), text)
      .then((ok) => ok && say("Saved"))
      .catch((e) => say(String(e)))
      .finally(() => {
        api.setPinned(pinned).catch(() => {});
        area.current?.focus({ preventScroll: true });
      });
  };

  const top = at - back;
  const first = Math.max(0, top - Math.ceil(sheet.h / step));
  const lastRow = Math.min(rows.length, top + 3);
  return (
    <div className={`type type--${paper}${light === "on" ? " is-lit" : ""}${full ? " is-full" : ""}`} onPointerDown={() => menu && setMenu(null)}>
      <header onPointerDown={(e) => e.stopPropagation()}>
        <button className={`type__sheets${menu === "sheets" ? " is-on" : ""}`} onClick={() => setMenu(menu === "sheets" ? null : "sheets")}>
          <FileText size={14} /> <b>{open?.text.trim() ? noteTitle(open.text) : "New sheet"}</b> <ChevronDown size={13} />
        </button>
        <div className="type__papers">
          {PAPERS.map((p) => (
            <button key={p.id} className={`swatch swatch--${p.id}${paper === p.id ? " is-on" : ""}`} title={`${p.name} page`} aria-pressed={paper === p.id} onClick={() => setPaper(p.id)} />
          ))}
        </div>
        <span className="type__count">{said ?? `${text.length.toLocaleString("en")} / ${MAX.toLocaleString("en")}`}</span>
        <button className="icon-btn" title={sound === "on" ? "Sound off" : "Sound on"} onClick={() => setSound(sound === "on" ? "off" : "on")}>
          {sound === "on" ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
        <button className="icon-btn" title={light === "on" ? "Light off" : "Light on"} onClick={() => setLight(light === "on" ? "off" : "on")}>
          {light === "on" ? <Lightbulb size={15} /> : <LightbulbOff size={15} />}
        </button>
        <button className={`icon-btn${menu === "share" ? " is-on" : ""}`} title="Copy or save" onClick={() => setMenu(menu === "share" ? null : "share")}>
          <Share size={14} />
        </button>
        <button className="icon-btn" title={full ? "Smaller (Esc)" : "Full size (F11)"} onClick={() => setFull(!full)}>
          {full ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
        <AnimatePresence>
          {menu === "sheets" ? (
            <motion.div key="sheets" className="type__menu" {...blurIn(false, { y: -6, blur: 0 })}>
              <button onClick={() => (pick(null), setMenu(null), area.current?.focus())}>
                <FilePlus2 size={14} /> <b>New sheet</b>
              </button>
              {(notes ?? []).map((n: Note) => (
                <div key={n.id} className={open?.id === n.id ? "is-on" : ""}>
                  <button onClick={() => (pick(n), setMenu(null), area.current?.focus())}>
                    <b>{noteTitle(n.text)}</b>
                    <small>{ago(n.updatedAt)}</small>
                  </button>
                  <button className="icon-btn" title="Delete" onClick={() => remove(n.id)}>
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </motion.div>
          ) : menu === "share" ? (
            <motion.div key="share" className="type__menu type__menu--right" {...blurIn(false, { y: -6, blur: 0 })}>
              <button disabled={!text} onClick={() => (copy(), setMenu(null))}>
                <Copy size={14} /> <b>Copy everything</b>
              </button>
              <button disabled={!text} onClick={() => (save(), setMenu(null))}>
                <FileDown size={14} /> <b>Save as a file…</b>
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </header>

      <div
        ref={pageRef}
        className="page no-slide"
        style={{ height: sheet.h, fontSize: px, lineHeight: `${step}px` }}
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={() => (from.current = null)}
        onPointerCancel={() => (from.current = null)}
        onWheel={wheel}
      >
        <motion.div className="page__beam" style={{ x: rideX }}>
          <div ref={beam} style={{ height: sheet.h - RAIL }} />
        </motion.div>
        <motion.div
          className="page__text"
          style={{ left, width: column, top: sheet.h - FOOT - step }}
          initial={false}
          animate={{ y: -top * step }}
          transition={typing}
        >
          {rows.slice(first, lastRow).map((r, i) => (
            <Line key={first + i} text={text} row={r} y={(first + i) * step} from={sel[0]} to={sel[1]} measure={measure} fresh={fresh} />
          ))}
          <i key={`${caret}-${text.length}`} className="page__caret" style={{ transform: `translate(${caretX}px, ${at * step}px)`, height: step }} />
          {!text ? <span className="page__hint">Start typing…</span> : null}
        </motion.div>
        <div className="page__rail" style={{ bottom: RAIL }} />
        <motion.div className="rider" style={{ x: rideX, bottom: RAIL }}>
          <i className="rider__bar" />
          <i className="rider__body" />
        </motion.div>
        <textarea
          ref={area}
          value={text}
          maxLength={MAX}
          spellCheck={false}
          aria-label="Typewriter"
          onChange={(e) => change(e.target.value, e.target.selectionEnd)}
          onSelect={sync}
          onKeyDown={key}
        />
      </div>
    </div>
  );
}
