// Word documents: read as pages, write in them, save them.

import { Bold, Check, Italic, MessageCircleQuestion, PenLine, Redo2, Replace, Underline, Undo2, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { askAbout, Dock, Sep, speak, Tool, useKeys } from "./parts";
import { bytesOf, dirty, mark, marked, say, type Doc, type Room } from "./store";
import { Paper, type Look } from "./word/paper";

class WordRoom implements Room {
  writes = false;
  scroll: number;
  zoom: number;
  constructor(
    doc: Doc,
    readonly paper: Paper,
  ) {
    const m = marked<{ y: number; zoom: number }>(doc.info);
    this.scroll = m.y ?? 0;
    this.zoom = m.zoom ?? 0;
  }
  save = async () => this.paper.save();
}

export async function open(doc: Doc): Promise<Room> {
  const bytes = await bytesOf(doc.info);
  if (bytes[0] !== 0x50) throw new Error("This document has a password, or it's in Word's old format (.doc).");
  return new WordRoom(doc, new Paper(bytes));
}

export function View({ doc, room }: { doc: Doc; room: WordRoom }) {
  const { paper } = room;
  const host = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [writes, setWrites] = useState(room.writes);
  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(room.zoom);
  const [, tick] = useState(0);
  const [talking, setTalking] = useState(false);
  const [find, setFind] = useState<{ what: string; by: string; at: number; of: number } | null>(null);
  const on = useRef(writes);
  on.current = writes;

  const dress = useCallback(() => {
    for (const p of sheet.current!.querySelectorAll<HTMLElement>("section p")) {
      if (!paper.mine(p)) continue;
      // Headers and footers are other files.
      if (on.current) p.contentEditable = "plaintext-only";
      else p.removeAttribute("contenteditable");
      p.spellcheck = false;
    }
  }, [paper]);

  const draw = useCallback(async () => {
    const top = host.current?.scrollTop;
    await paper.draw(sheet.current!);
    dress();
    if (host.current && top) host.current.scrollTop = top;
    tick((n) => n + 1);
  }, [paper, dress]);

  useEffect(() => {
    let gone = false;
    draw()
      .then(() => {
        if (gone) return;
        // As wide as there's room.
        const page = sheet.current!.querySelector<HTMLElement>("section");
        if (page && !room.zoom) {
          room.zoom = Math.max(0.4, Math.min(1.35, (host.current!.clientWidth - 60) / page.offsetWidth));
          setZoom(room.zoom);
        }
        setReady(true);
        requestAnimationFrame(() => host.current && (host.current.scrollTop = room.scroll));
      })
      .catch((e) => !gone && say(`This document can't be drawn: ${e instanceof Error ? e.message : e}`, 9000));
    const el = host.current!;
    return () => {
      gone = true;
      speak(null);
      mark(doc.key, { y: room.scroll, zoom: room.zoom }, el.scrollHeight > el.clientHeight ? (room.scroll + el.clientHeight) / el.scrollHeight : 1);
    };
  }, [doc.key, draw, room]);

  const put = (now: boolean) => {
    room.writes = now;
    on.current = now;
    setWrites(now);
    dress();
    if (now) say("Click where you want to write");
  };
  const changed = () => {
    dirty(doc.key);
    tick((n) => n + 1);
  };
  const paraOf = (n: EventTarget | Node | null) => (n instanceof Node ? ((n.nodeType === 1 ? (n as Element) : n.parentElement)?.closest<HTMLElement>("p") ?? null) : null);
  const caret = (node: Node, at: number) => {
    paraOf(node)?.focus({ preventScroll: true });
    window.getSelection()?.setBaseAndExtent(node, at, node, at);
  };

  const format = async (how: Look) => {
    const s = window.getSelection();
    if (!s?.rangeCount || s.isCollapsed) return say("Select the words first");
    const r = s.getRangeAt(0);
    // The ends can lie between pieces: take the letters inside.
    const inside: Text[] = [];
    const walk = document.createTreeWalker(sheet.current!, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) if (r.intersectsNode(walk.currentNode)) inside.push(walk.currentNode as Text);
    const spots = inside.flatMap((n) => {
      const [a, b] = [n === r.startContainer ? r.startOffset : 0, n === r.endContainer ? r.endOffset : n.length];
      const [x, y] = [paper.spot(n, a), paper.spot(n, b)];
      return a < b && x && y ? [[x, y] as const] : [];
    });
    if (!spots.length) return;
    const kept = paper.look(spots[0][0], spots[spots.length - 1][1], how);
    if (!kept) return;
    changed();
    await draw();
    const [a, b] = [paper.find(kept[0]), paper.find(kept[1])];
    if (a && b) {
      paraOf(a.node)?.focus({ preventScroll: true });
      window.getSelection()?.setBaseAndExtent(a.node, a.at, b.node, b.at);
    }
  };
  const undo = async (redo = false) => {
    if (!paper.undo(redo)) return;
    dirty(doc.key, paper.canUndo);
    await draw();
  };

  // ───── finding ─────
  const hits = useRef<Range[]>([]);
  const look = (what: string, step = 0) => {
    const all = (hits.current = []) as Range[];
    CSS.highlights?.delete("ash-find");
    CSS.highlights?.delete("ash-found");
    const q = what.toLowerCase();
    if (q)
      for (const p of sheet.current!.querySelectorAll("section p")) {
        const nodes: [Text, number][] = [];
        let text = "";
        const walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          nodes.push([walk.currentNode as Text, text.length]);
          text += (walk.currentNode as Text).data;
        }
        const place = (n: number, end: boolean): [Text, number] => {
          const f = nodes.filter(([, s]) => (end ? s < n : s <= n)).pop()!;
          return [f[0], n - f[1]];
        };
        const low = text.toLowerCase();
        for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) {
          const r = document.createRange();
          r.setStart(...place(i, false));
          r.setEnd(...place(i + q.length, true));
          all.push(r);
        }
      }
    const at = all.length ? (((find?.at ?? 0) + step) % all.length + all.length) % all.length : 0;
    if (all.length) {
      CSS.highlights?.set("ash-find", new Highlight(...all));
      CSS.highlights?.set("ash-found", new Highlight(all[at]));
      const b = all[at].getBoundingClientRect();
      const h = host.current!.getBoundingClientRect();
      if (b.top < h.top + 40 || b.bottom > h.bottom - 70) host.current!.scrollBy({ top: b.top - h.top - h.height / 3, behavior: "smooth" });
    }
    setFind((f) => ({ by: f?.by ?? "", what, at, of: all.length }));
  };
  const shutFind = () => {
    CSS.highlights?.delete("ash-find");
    CSS.highlights?.delete("ash-found");
    setFind(null);
  };
  useEffect(
    () => () => {
      CSS.highlights?.delete("ash-find");
      CSS.highlights?.delete("ash-found");
    },
    [],
  );

  const zoomTo = (z: number) => {
    const el = host.current!;
    const k = (el.scrollTop + el.clientHeight / 2) / el.scrollHeight;
    room.zoom = Math.max(0.3, Math.min(3, z));
    setZoom(room.zoom);
    requestAnimationFrame(() => (el.scrollTop = k * el.scrollHeight - el.clientHeight / 2));
  };
  const chosen = () => window.getSelection()?.toString().trim() || paper.words();
  useKeys((e, k) => {
    if (e.ctrlKey || e.metaKey) {
      if (k === "f") return setFind({ what: "", by: "", at: 0, of: 0 }), true;
      if (k === "z") return undo(e.shiftKey), true;
      if (k === "y") return undo(true), true;
      if (k === "+" || k === "=") return zoomTo(zoom * 1.12), true;
      if (k === "-") return zoomTo(zoom / 1.12), true;
      if (k === "e") return put(!writes), true;
      return false;
    }
    if (k === "escape" && find) return shutFind(), true;
    if (k === "escape" && writes) return put(false), true;
    if (k === " " || k === "pagedown") return host.current!.scrollBy({ top: host.current!.clientHeight * 0.85, behavior: "smooth" }), true;
    if (k === "pageup") return host.current!.scrollBy({ top: host.current!.clientHeight * -0.85, behavior: "smooth" }), true;
    if (k === "arrowdown" || k === "arrowup") return host.current!.scrollBy({ top: k === "arrowdown" ? 90 : -90, behavior: "smooth" }), true;
    return /^[a-z0-9]$/.test(k);
  });

  const key = (e: React.KeyboardEvent) => {
    const p = paraOf(e.target);
    if (!writes || !p) return;
    const s = window.getSelection()!;
    const { focusNode: n, focusOffset: o } = s;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if ("biu".includes(k) && k.length === 1) {
        e.preventDefault();
        format(k as Look);
      } else if (k === "z" || k === "y") {
        e.preventDefault();
        undo(k === "y" || e.shiftKey);
      } else if (k === "e") {
        e.preventDefault();
        put(false);
      }
      return;
    }
    if (e.key === "Escape") {
      e.stopPropagation();
      p.blur();
      return;
    }
    if (!n) return;
    const start = () => {
      const r = document.createRange();
      r.setStart(p, 0);
      r.setEnd(n, o);
      return !r.toString();
    };
    if (e.key === "Enter") {
      e.preventDefault();
      if (!s.isCollapsed) s.deleteFromDocument();
      const q = paper.split(p, s.focusNode!, s.focusOffset);
      if (q) {
        q.contentEditable = "plaintext-only";
        const walk = document.createTreeWalker(q, NodeFilter.SHOW_TEXT);
        const t = walk.nextNode();
        q.focus({ preventScroll: true });
        s.setBaseAndExtent(t ?? q, 0, t ?? q, 0);
        q.scrollIntoView({ block: "nearest" });
        changed();
      }
    } else if (e.key === "Backspace" && s.isCollapsed && start()) {
      e.preventDefault();
      const to = paper.join(p);
      if (to) {
        caret(to.node, to.at);
        changed();
      }
    } else if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && !e.shiftKey) {
      // Each paragraph is a field of its own: the caret walks between them.
      const back = e.key === "ArrowUp" || e.key === "ArrowLeft";
      const r = s.getRangeAt(0).cloneRange();
      const c = r.getClientRects()[0] ?? p.getBoundingClientRect();
      const b = p.getBoundingClientRect();
      const line = Math.max(c.height, 8);
      const end = document.createRange();
      end.selectNodeContents(p);
      end.setStart(n, o);
      const leave = e.key === "ArrowLeft" ? start() : e.key === "ArrowRight" ? !end.toString() : back ? c.top - b.top < line * 0.7 : b.bottom - c.bottom < line * 0.7;
      if (!leave) return;
      const all = [...sheet.current!.querySelectorAll<HTMLElement>("section p[contenteditable]")];
      const q = all[all.indexOf(p) + (back ? -1 : 1)];
      if (!q) return;
      e.preventDefault();
      q.focus({ preventScroll: true });
      q.scrollIntoView({ block: "nearest" });
      const qb = q.getBoundingClientRect();
      const at = e.key === "ArrowUp" || e.key === "ArrowDown" ? document.caretPositionFromPoint?.(Math.max(qb.left + 1, Math.min(qb.right - 1, c.left)), back ? qb.bottom - 4 : qb.top + 4) : null;
      if (at && q.contains(at.offsetNode)) s.collapse(at.offsetNode, at.offset);
      else {
        s.selectAllChildren(q);
        if (back) s.collapseToEnd();
        else s.collapseToStart();
      }
    }
  };
  return (
    <div className="vroom word">
      <div
        className={`word__room no-slide${writes ? " is-writing" : ""}${ready ? "" : " is-wait"}`}
        ref={host}
        tabIndex={-1}
        onScroll={(e) => (room.scroll = e.currentTarget.scrollTop)}
        onKeyDown={key}
        onBeforeInput={() => paper.step(true)}
        onInput={(e) => {
          const p = paraOf(e.target);
          if (!p) return;
          paper.typed(p);
          changed();
        }}
        onClick={(e) => (e.target as HTMLElement).closest("a") && e.preventDefault()}
        onDoubleClick={() => !writes && say("Press “Write” below (Ctrl E) to change the text")}
      >
        <div className="word__sheet" ref={sheet} style={{ zoom: zoom || 1 }} />
      </div>
      {ready ? null : (
        <div className="word__wait">
          <div className="pane__load" />
        </div>
      )}
      {find ? (
        <div className="pages__find">
          <input autoFocus placeholder="Find" value={find.what} onChange={(e) => look(e.target.value)} onKeyDown={(e) => (e.stopPropagation(), e.key === "Enter" ? look(find.what, e.shiftKey ? -1 : 1) : e.key === "Escape" && shutFind())} />
          <small>{find.what ? (find.of ? `${find.at + 1} of ${find.of}` : "nothing") : ""}</small>
          <input placeholder="Replace with" value={find.by} onChange={(e) => setFind({ ...find, by: e.target.value })} onKeyDown={(e) => (e.stopPropagation(), e.key === "Escape" && shutFind())} />
          <button
            title="Replace all"
            onClick={async () => {
              const n = paper.replace(find.what, find.by);
              if (n) {
                changed();
                await draw();
              }
              say(n ? `Replaced ${n}` : "Nothing to replace");
              look(find.what);
            }}
          >
            <Replace size={14} />
          </button>
          <button title="Close" onClick={shutFind}>
            <X size={13} />
          </button>
        </div>
      ) : null}
      <Dock busy={writes}>
        <Tool wide on={writes} title={writes ? "Done writing (Ctrl E)" : "Write in it (Ctrl E)"} onClick={() => put(!writes)}>
          {writes ? <Check size={14} /> : <PenLine size={14} />} {writes ? "Done" : "Write"}
        </Tool>
        {writes ? (
          // The selection must stay while you press these.
          <span className="vdock__group" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
            <Tool title="Bold (Ctrl B)" onClick={() => format("b")}>
              <Bold size={14} />
            </Tool>
            <Tool title="Italic (Ctrl I)" onClick={() => format("i")}>
              <Italic size={14} />
            </Tool>
            <Tool title="Underlined (Ctrl U)" onClick={() => format("u")}>
              <Underline size={14} />
            </Tool>
          </span>
        ) : null}
        {paper.canUndo || paper.canRedo ? (
          <>
            <Tool title="Undo (Ctrl Z)" disabled={!paper.canUndo} onClick={() => undo()}>
              <Undo2 size={14} />
            </Tool>
            <Tool title="Redo (Ctrl Y)" disabled={!paper.canRedo} onClick={() => undo(true)}>
              <Redo2 size={14} />
            </Tool>
          </>
        ) : null}
        <Sep />
        <Tool title="Smaller (Ctrl −)" onClick={() => zoomTo(zoom / 1.12)}>
          −
        </Tool>
        <Tool wide title="As large as on paper" onClick={() => zoomTo(1)}>
          {Math.round((zoom || 1) * 100)}%
        </Tool>
        <Tool title="Larger (Ctrl +)" onClick={() => zoomTo(zoom * 1.12)}>
          +
        </Tool>
        <Sep />
        <Tool on={!!find} title="Find and replace (Ctrl F)" onClick={() => (find ? shutFind() : setFind({ what: "", by: "", at: 0, of: 0 }))}>
          <Replace size={14} />
        </Tool>
        <Tool on={talking} title={talking ? "Stop" : "Read it (or what you selected) aloud"} onClick={() => (setTalking(!talking), speak(talking ? null : chosen(), () => setTalking(false)))}>
          <Volume2 size={15} />
        </Tool>
        <Tool title="Ask about it (or what you selected)" onClick={() => askAbout(chosen(), window.getSelection()?.toString().trim() ? undefined : "Sum this document up in a few points:")}>
          <MessageCircleQuestion size={15} />
        </Tool>
      </Dock>
    </div>
  );
}
