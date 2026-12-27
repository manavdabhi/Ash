// Slides: look through them, show them on the whole screen, change their words.

import { Check, ChevronLeft, ChevronRight, MessageCircleQuestion, PenLine, Presentation, StickyNote } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import { setFull } from "@/overlay/controller";
import { useUi } from "@/store/ui";
import { askAbout, Dock, Sep, Tool, useKeys } from "./parts";
import { Deck } from "./slides/deck";
import { bytesOf, dirty, mark, marked, type Doc, type Room } from "./store";

class SlidesRoom implements Room {
  at: number;
  side = true;
  constructor(
    doc: Doc,
    readonly deck: Deck,
  ) {
    this.at = Math.min(deck.slides.length - 1, marked<{ at: number }>(doc.info).at ?? 0);
  }
  save = async () => this.deck.save();
  close = () => this.deck.close();
}

export async function open(doc: Doc): Promise<Room> {
  return new SlidesRoom(doc, new Deck(await bytesOf(doc.info)));
}

const Small = memo(function Small({ deck, i, on, go, version }: { deck: Deck; i: number; on: boolean; go: (i: number) => void; version: number }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const o = new IntersectionObserver((e) => {
      if (!e.some((x) => x.isIntersecting)) return;
      o.disconnect();
      const s = deck.draw(i);
      s.style.zoom = String(132 / deck.w);
      s.inert = true;
      el.querySelector("span")!.replaceChildren(s);
    });
    o.observe(el);
    return () => o.disconnect();
  }, [deck, i, version]);
  useEffect(() => {
    if (on) ref.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  return (
    <button ref={ref} className={`vthumb${on ? " is-on" : ""}`} onClick={() => go(i)}>
      <span style={{ width: 132, height: (132 * deck.h) / deck.w }} />
      <small>
        {i + 1}
        {deck.slides[i].hidden ? " · hidden" : ""}
      </small>
    </button>
  );
});

export function View({ doc, room }: { doc: Doc; room: SlidesRoom }) {
  const { deck } = room;
  const [at, setAt] = useState(room.at);
  const [writes, setWrites] = useState(false);
  const [notes, setNotes] = useState(false);
  const [versions, setVersions] = useState<Record<number, number>>({});
  const [box, setBox] = useState({ w: 600, h: 400 });
  const full = useUi((s) => s.full);
  const [show, setShow] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const all = deck.slides.length;
  const go = (i: number) => {
    room.at = Math.max(0, Math.min(all - 1, i));
    setAt(room.at);
  };
  useEffect(() => {
    const o = new ResizeObserver(() => host.current && setBox({ w: host.current.clientWidth, h: host.current.clientHeight }));
    o.observe(host.current!);
    return () => o.disconnect();
  }, []);
  useEffect(() => {
    const s = deck.draw(at);
    for (const p of s.querySelectorAll<HTMLElement>("p")) {
      if (!deck.mine(p)) continue;
      p.spellcheck = false;
      if (writes) p.contentEditable = "plaintext-only";
    }
    place.current!.replaceChildren(s);
    s.animate?.([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 190, easing: "ease-out" });
    mark(doc.key, { at }, (at + 1) / all);
  }, [deck, at, writes, doc.key, all]);
  useEffect(() => {
    if (!full) setShow(false);
  }, [full]);
  const present = () => {
    setWrites(false);
    setShow(true);
    setFull(true);
  };
  useKeys((e, k) => {
    if (e.ctrlKey || e.metaKey) return k === "e" ? (setWrites(!writes), true) : false;
    if (["arrowright", "arrowdown", "pagedown", " ", "enter"].includes(k)) return go(at + 1), true;
    if (["arrowleft", "arrowup", "pageup", "backspace"].includes(k)) return go(at - 1), true;
    if (k === "home") return go(0), true;
    if (k === "end") return go(all - 1), true;
    if (k === "f5" || k === "f") return present(), true;
    if (k === "escape" && writes) return setWrites(false), true;
    return /^[a-z0-9]$/.test(k);
  });
  const k = Math.min((box.w - (show ? 0 : 28)) / deck.w, (box.h - (show ? 0 : 28)) / deck.h);
  const note = notes ? deck.notes(at) : "";
  return (
    <div className={`vroom deck${show ? " is-show" : ""}`}>
      {show ? null : (
        <aside className="vside deck__side">
          <div className="vside__list no-slide">
            {deck.slides.map((s, i) => (
              <Small key={s.path} deck={deck} i={i} on={i === at} go={go} version={versions[i] ?? 0} />
            ))}
          </div>
        </aside>
      )}
      <div className="deck__main">
        <div className="deck__room no-slide" ref={host} onClick={() => show && go(at + 1)} onWheel={(e) => !writes && Math.abs(e.deltaY) > 30 && wheel(() => go(at + Math.sign(e.deltaY)))}>
          <div
            className={writes ? "deck__at is-writing" : "deck__at"}
            ref={place}
            style={{ zoom: Math.max(0.05, k) }}
            onInput={(e) => {
              const p = (e.target as HTMLElement).closest("p");
              if (!p) return;
              deck.typed(p);
              dirty(doc.key);
            }}
            onBlur={() => writes && setVersions((v) => ({ ...v, [at]: (v[at] ?? 0) + 1 }))}
            onKeyDown={(e) => {
              // One line stays one line; Esc lets go of it.
              if (e.key === "Enter") e.preventDefault();
              if (e.key === "Escape") (e.stopPropagation(), (e.target as HTMLElement).blur());
            }}
          />
        </div>
        {notes ? <div className="deck__notes no-slide">{note || "No notes on this slide."}</div> : null}
        <Dock busy={writes}>
          <Tool title="Back (←)" onClick={() => go(at - 1)}>
            <ChevronLeft size={16} />
          </Tool>
          <span className="vdock__say">
            <b>{at + 1}</b> / {all}
          </span>
          <Tool title="Next (→)" onClick={() => go(at + 1)}>
            <ChevronRight size={16} />
          </Tool>
          <Sep />
          <Tool wide title="Show it on the whole screen (F5)" on={show} onClick={() => (show ? setFull(false) : present())}>
            <Presentation size={15} /> {show ? "Stop" : "Present"}
          </Tool>
          {show ? null : (
            <>
              <Tool wide on={writes} title="Change its words (Ctrl E)" onClick={() => setWrites(!writes)}>
                {writes ? <Check size={14} /> : <PenLine size={14} />} {writes ? "Done" : "Write"}
              </Tool>
              <Tool on={notes} title="Notes of the speaker" onClick={() => setNotes(!notes)}>
                <StickyNote size={14} />
              </Tool>
              <Tool title="Ask about these slides" onClick={() => askAbout(deck.slides.map((_, i) => deck.words(i)).join("\n\n"), "Sum these slides up in a few points:")}>
                <MessageCircleQuestion size={15} />
              </Tool>
            </>
          )}
        </Dock>
      </div>
    </div>
  );
}

let last = 0;
/** One slide for one push of the wheel. */
const wheel = (f: () => void) => {
  const now = Date.now();
  if (now - last < 260) return;
  last = now;
  f();
};
