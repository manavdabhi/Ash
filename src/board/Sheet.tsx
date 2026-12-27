// The board you draw on. Three layers: the surface, the ink, and what's just
// being drawn; only that one is redrawn while you draw.

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointer } from "react";
import { drawItem, drawStroke, drawSurface, HAND, loadPictures } from "./draw";
import { BH, boxOf, BW, colorOf, hits, moved, scaled, SIZES, straighten, type Item, type Points, type Shape, type Stroke } from "./model";
import { current, edit, nextId, sizeOf, useDesk } from "./store";

interface View {
  /** 1: the whole board. */
  z: number;
  x: number;
  y: number;
}
const WHOLE: View = { z: 1, x: 0, y: 0 };
/** Held still this long: a line, a box, a circle. */
const HOLD = 520;

type Act =
  | { what: "draw"; item: Stroke; hold: number }
  | { what: "shape"; item: Shape }
  | { what: "move"; from: [number, number]; item: Item; at: Item }
  | { what: "size"; item: Item; at: Item }
  | { what: "pan"; from: [number, number]; view: View }
  | { what: "laser" };

export function Sheet({ replay, onReplayed }: { replay: number; onReplayed: () => void }) {
  const board = useDesk(current)!;
  const tool = useDesk((s) => s.tool);
  const picked = useDesk((s) => s.picked);
  const size = useDesk(sizeOf);
  const host = useRef<HTMLDivElement>(null);
  const [surface, ink, live] = [useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null), useRef<HTMLCanvasElement>(null)];
  const ring = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState(WHOLE);
  const [typing, setTyping] = useState<{ id: number | null; x: number; y: number; text: string; size: number; color: string } | null>(null);
  const act = useRef<Act | null>(null);
  const frame = useRef(0);
  const drawn = useRef<{ key: string; items: Item[] }>({ key: "", items: [] });
  const space = useRef(false);
  const trail = useRef<{ x: number; y: number; at: number }[]>([]);

  // As large as fits.
  useLayoutEffect(() => {
    const el = host.current!.closest(".board__place")!;
    const fit = () => {
      const [w, h] = [el.clientWidth - 20, el.clientHeight - 20];
      const k = Math.min(w / BW, h / BH);
      setBox({ w: Math.floor(BW * k), h: Math.floor(BH * k) });
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const k = (box.w / BW) * view.z;
  const aim = (c: HTMLCanvasElement | null) => {
    const g = c!.getContext("2d")!;
    g.setTransform(k * dpr, 0, 0, k * dpr, -view.x * k * dpr, -view.y * k * dpr);
    return g;
  };
  const wipe = (c: HTMLCanvasElement | null) => {
    const g = c!.getContext("2d")!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c!.width, c!.height);
  };

  useEffect(() => setView(WHOLE), [board.id]);

  const place = `${box.w}x${box.h}|${view.z},${view.x.toFixed(1)},${view.y.toFixed(1)}`;
  useLayoutEffect(() => {
    if (!box.w) return;
    for (const c of [surface, ink, live]) {
      const [w, h] = [Math.round(box.w * dpr), Math.round(box.h * dpr)];
      if (c.current!.width !== w || c.current!.height !== h) {
        c.current!.width = w;
        c.current!.height = h;
        drawn.current.key = "";
      }
    }
    drawSurface(aim(surface.current), board.kind, board.paper);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, board.id, board.kind, board.paper]);

  // Ink: only what's new, unless something else changed.
  useLayoutEffect(() => {
    if (!box.w || replay) return;
    let off = false;
    const key = `${place}|${board.id}|${board.kind}`;
    const go = () => {
      if (off) return;
      const { key: was, items } = drawn.current;
      const more = was === key && board.items.length >= items.length && items.every((i, n) => i === board.items[n]);
      if (!more) wipe(ink.current);
      const g = aim(ink.current);
      for (const i of board.items.slice(more ? items.length : 0)) if (i.id !== typing?.id) drawItem(g, i, board.kind);
      drawn.current = { key: typing?.id ? "" : key, items: board.items };
      if (!act.current) wipe(live.current);
    };
    if (board.items.some((i) => i.t === "image" || i.t === "text")) loadPictures(board.items).then(go);
    else go();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, board.id, board.kind, board.items, replay, typing?.id]);

  // Watch it being drawn again.
  useEffect(() => {
    if (!replay) return;
    let raf = 0;
    const lengths = board.items.map((i) => (i.t === "stroke" ? Math.max(6, i.pts.length / 3) : 24));
    const all = lengths.reduce((a, b) => a + b, 0);
    // Long ones go faster: never more than half a minute.
    const speed = Math.min(Math.max(0.09, all / 30_000), all / 900);
    const began = performance.now();
    let done = 0;
    wipe(ink.current);
    drawn.current.key = "";
    const step = () => {
      let left = (performance.now() - began) * speed;
      let n = 0;
      while (n < board.items.length && left >= lengths[n]) left -= lengths[n++];
      const g = aim(ink.current);
      for (; done < n; done++) drawItem(g, board.items[done], board.kind);
      wipe(live.current);
      const i = board.items[n];
      if (!i) return onReplayed();
      if (i.t === "stroke" && i.tool !== "eraser" && i.tool !== "duster") drawStroke(aim(live.current), { ...i, pts: i.pts.slice(0, Math.max(1, Math.round(left)) * 3) }, board.kind);
      raf = requestAnimationFrame(step);
    };
    loadPictures(board.items).then(() => (raf = requestAnimationFrame(step)));
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replay]);

  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = host.current!.getBoundingClientRect();
    // The island may be scaled as a whole.
    const s = box.w / b.width;
    return [((e.clientX - b.left) * s) / k + view.x, ((e.clientY - b.top) * s) / k + view.y];
  };
  const hold = (v: View): View => {
    const z = Math.max(1, Math.min(6, v.z));
    return { z, x: Math.max(0, Math.min(BW - BW / z, v.x)), y: Math.max(0, Math.min(BH - BH / z, v.y)) };
  };

  const redraw = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const a = act.current;
      wipe(live.current);
      if (!a) return;
      const g = aim(live.current);
      if (a.what === "draw") drawStroke(g, a.item, board.kind, false);
      else if (a.what === "shape") drawItem(g, a.item, board.kind);
      else if (a.what === "move" || a.what === "size") drawItem(g, a.at, board.kind);
    });
  };

  // The eraser redraws the ink each frame; from a picture of it that's cheap.
  const under = useRef<HTMLCanvasElement | null>(null);
  const rub = (item: Stroke) => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (!under.current || act.current?.what !== "draw") return;
      const c = ink.current!;
      wipe(c);
      c.getContext("2d")!.drawImage(under.current, 0, 0);
      drawStroke(aim(c), item, board.kind, false);
      drawn.current.key = "";
    });
  };

  const laser = () => {
    cancelAnimationFrame(frame.current);
    const step = () => {
      const now = performance.now();
      trail.current = trail.current.filter((p) => now - p.at < 900);
      wipe(live.current);
      const g = aim(live.current);
      g.lineCap = "round";
      for (let i = 1; i < trail.current.length; i++) {
        const [a, b] = [trail.current[i - 1], trail.current[i]];
        const l = 1 - (now - b.at) / 900;
        g.strokeStyle = `rgba(167, 139, 250, ${l})`;
        g.shadowColor = "#8b5cf6";
        g.shadowBlur = 18;
        g.lineWidth = 3 + 9 * l;
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
      g.shadowBlur = 0;
      if (trail.current.length || act.current?.what === "laser") frame.current = requestAnimationFrame(step);
      else {
        frame.current = 0;
        wipe(live.current);
      }
    };
    frame.current = requestAnimationFrame(step);
  };

  const finishText = () => {
    if (!typing) return;
    const items = current()!.items;
    const text = typing.text.trimEnd();
    if (typing.id) edit(text ? items.map((i) => (i.id === typing.id ? { ...i, text } : i)) : items.filter((i) => i.id !== typing.id));
    else if (text) edit([...items, { t: "text", id: nextId(), x: typing.x, y: typing.y, text, color: typing.color, size: typing.size }]);
    drawn.current.key = "";
    setTyping(null);
  };

  const down = (e: RPointer) => {
    if (replay || act.current) return;
    if (typing) return finishText();
    const [x, y] = at(e);
    const s = useDesk.getState();
    host.current!.setPointerCapture(e.pointerId);
    if (e.button === 1 || space.current) {
      act.current = { what: "pan", from: [e.clientX, e.clientY], view };
      return;
    }
    if (e.button !== 0) return;
    const pressure = e.pointerType === "pen" ? e.pressure : 0.5;
    if (tool === "laser") {
      act.current = { what: "laser" };
      trail.current = [{ x, y, at: performance.now() }];
      return laser();
    }
    if (tool === "text") {
      e.preventDefault();
      const there = [...board.items].reverse().find((i) => i.t === "text" && hits(i, x, y));
      if (there?.t === "text") setTyping({ ...there });
      else setTyping({ id: null, x, y: y - size * 0.7, text: "", size, color: s.color });
      return;
    }
    if (tool === "select") {
      const now = board.items.find((i) => i.id === picked);
      if (now) {
        const b = boxOf(now);
        if (Math.hypot(x - b.x - b.w, y - b.y - b.h) < 22 / k) {
          act.current = { what: "size", item: now, at: now };
          return;
        }
      }
      const hit = [...board.items].reverse().find((i) => hits(i, x, y, 10 / k));
      useDesk.setState({ picked: hit?.id ?? null });
      if (hit) act.current = { what: "move", from: [x, y], item: hit, at: hit };
      return;
    }
    if (tool === "shape") {
      act.current = { what: "shape", item: { t: "shape", id: nextId(), kind: s.shape, tool: s.pen === "wide" ? "pen" : s.pen, color: s.color, size, fill: s.fill, x1: x, y1: y, x2: x, y2: y } };
      return;
    }
    // A pen's other end rubs out.
    const what = e.buttons & 32 ? "eraser" : tool;
    const item: Stroke = { t: "stroke", id: nextId(), tool: what, color: s.color, size: what === tool ? size : SIZES.eraser[s.width.eraser], pts: [x, y, pressure] };
    if (what === "eraser" || what === "duster") {
      const c = (under.current ??= document.createElement("canvas"));
      c.width = ink.current!.width;
      c.height = ink.current!.height;
      c.getContext("2d")!.drawImage(ink.current!, 0, 0);
    }
    act.current = { what: "draw", item, hold: 0 };
    more(e, true);
  };

  /** Held still at the end of a drawing. */
  const snap = () => {
    const a = act.current;
    if (a?.what !== "draw" || a.item.tool === "eraser" || a.item.tool === "duster") return;
    const s = straighten(a.item.pts);
    if (!s) return;
    act.current = { what: "shape", item: { t: "shape", id: a.item.id, tool: a.item.tool, color: a.item.color, size: a.item.size * 0.8, fill: false, ...s } };
    snapped.current = true;
    redraw();
  };
  const snapped = useRef(false);

  const more = (e: RPointer, first = false) => {
    if (ring.current) {
      const b = host.current!.getBoundingClientRect();
      const s = box.w / b.width;
      ring.current.style.transform = `translate(${(e.clientX - b.left) * s}px, ${(e.clientY - b.top) * s}px) translate(-50%, -50%)`;
    }
    const a = act.current;
    if (!a) return;
    const [x, y] = at(e);
    if (a.what === "pan") {
      const s = box.w / host.current!.getBoundingClientRect().width;
      return setView(hold({ z: a.view.z, x: a.view.x - ((e.clientX - a.from[0]) * s) / k, y: a.view.y - ((e.clientY - a.from[1]) * s) / k }));
    }
    if (a.what === "laser") {
      trail.current.push({ x, y, at: performance.now() });
      return;
    }
    if (a.what === "draw") {
      const events = first ? [] : (e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent]);
      const pts: Points = a.item.pts;
      let went = false;
      for (const c of events.length ? events : first ? [] : [e.nativeEvent]) {
        const [cx, cy] = at(c);
        if (Math.hypot(cx - pts[pts.length - 3], cy - pts[pts.length - 2]) < 1.2 / view.z) continue;
        pts.push(Math.round(cx * 10) / 10, Math.round(cy * 10) / 10, c.pointerType === "pen" ? Math.round(c.pressure * 100) / 100 : 0.5);
        went = true;
      }
      // Shift: a straight line from the start.
      if (e.shiftKey && pts.length > 6) pts.splice(3, pts.length - 6);
      if (went || first) {
        window.clearTimeout(a.hold);
        a.hold = window.setTimeout(snap, HOLD);
        if (a.item.tool === "eraser" || a.item.tool === "duster") rub(a.item);
        else redraw();
      }
      return;
    }
    if (a.what === "shape") {
      // Recognized while drawing: it stays put.
      if (snapped.current) return;
      let [x2, y2] = [x, y];
      if (e.shiftKey) {
        const [dx, dy] = [x - a.item.x1, y - a.item.y1];
        if (a.item.kind === "line" || a.item.kind === "arrow") {
          const t = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12);
          const l = Math.hypot(dx, dy);
          [x2, y2] = [a.item.x1 + Math.cos(t) * l, a.item.y1 + Math.sin(t) * l];
        } else {
          const l = Math.max(Math.abs(dx), Math.abs(dy));
          [x2, y2] = [a.item.x1 + Math.sign(dx || 1) * l, a.item.y1 + Math.sign(dy || 1) * l];
        }
      }
      a.item = { ...a.item, x2, y2 };
      return redraw();
    }
    if (a.what === "move" || a.what === "size") {
      const before = a.at;
      if (a.what === "move") a.at = moved(a.item, x - a.from[0], y - a.from[1]);
      else {
        const b = boxOf(a.item);
        a.at = scaled(a.item, Math.max(0.1, Math.max((x - b.x) / b.w, (y - b.y) / b.h)));
      }
      const items = current()!.items;
      // The first move is a step of its own; the rest belongs to it.
      edit(items.map((i) => (i === before ? a.at : i)), before !== a.item);
    }
  };

  const up = (e: RPointer) => {
    const a = act.current;
    act.current = null;
    snapped.current = false;
    host.current?.releasePointerCapture?.(e.pointerId);
    if (!a) return;
    if (a.what === "draw") {
      window.clearTimeout(a.hold);
      if (a.item.tool === "eraser" || a.item.tool === "duster") {
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        if (!current()!.items.length) return wipe(ink.current);
      }
      if (a.item.pts.length === 3) a.item.pts.push(a.item.pts[0] + 0.5, a.item.pts[1] + 0.5, a.item.pts[2]);
      edit([...current()!.items, a.item]);
    } else if (a.what === "shape") {
      if (Math.hypot(a.item.x2 - a.item.x1, a.item.y2 - a.item.y1) > 6) edit([...current()!.items, a.item]);
      else wipe(live.current);
    }
  };

  // Wheel: closer with Ctrl, along otherwise. The browser would zoom Ash itself.
  useEffect(() => {
    const el = host.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const b = el.getBoundingClientRect();
      const [u, v] = [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
      setView((w) => {
        if (!e.ctrlKey) return hold({ ...w, x: w.x + ((e.shiftKey ? e.deltaY : e.deltaX) / w.z) * 1.4, y: w.y + ((e.shiftKey ? 0 : e.deltaY) / w.z) * 1.4 });
        const z = Math.max(1, Math.min(6, w.z * Math.exp(-e.deltaY / 400)));
        return hold({ z, x: w.x + u * (BW / w.z - BW / z), y: w.y + v * (BH / w.z - BH / z) });
      });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    const key = (e: KeyboardEvent) => {
      if (e.code !== "Space" || (e.target as HTMLElement).closest?.("textarea, input")) return;
      space.current = e.type === "keydown";
      e.preventDefault();
      el.classList.toggle("is-pan", space.current);
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const sel = tool === "select" ? board.items.find((i) => i.id === picked) : undefined;
  const b = sel && boxOf(sel);
  const px = (v: number, o: number) => (v - o) * k;
  const round = ["pen", "fine", "wide", "eraser", "duster", "shape"].includes(tool);
  return (
    <div className={`sheet sheet--${board.kind} no-slide`} style={{ width: box.w + 20, height: box.h + 20 }}>
      <div className={`sheet__at is-${tool}`} ref={host} style={{ width: box.w, height: box.h }} onPointerDown={down} onPointerMove={(e) => more(e)} onPointerUp={up} onPointerCancel={up} onDoubleClick={(e) => {
        const [x, y] = at(e);
        const t = tool === "select" && [...board.items].reverse().find((i) => i.t === "text" && hits(i, x, y));
        if (t && t.t === "text") setTyping({ ...t });
      }}>
        <canvas ref={surface} />
        <canvas ref={ink} />
        <canvas ref={live} />
        {b ? <i className="sheet__sel" style={{ left: px(b.x, view.x) - 5, top: px(b.y, view.y) - 5, width: b.w * k + 10, height: b.h * k + 10 }} /> : null}
        {round ? <i ref={ring as never} className={`sheet__ring${tool === "duster" ? " is-duster" : ""}`} style={{ width: size * k, height: size * k * (tool === "duster" ? 0.62 : 1) }} /> : null}
        {typing ? (
          <textarea
            className="sheet__type"
            autoFocus
            spellCheck={false}
            value={typing.text}
            rows={typing.text.split("\n").length}
            cols={Math.max(4, ...typing.text.split("\n").map((l) => l.length + 2))}
            style={{ left: px(typing.x, view.x), top: px(typing.y, view.y), fontSize: typing.size * k, color: colorOf(typing.color, board.kind), fontFamily: HAND }}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setTyping({ ...typing, text: e.target.value })}
            onBlur={finishText}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) finishText();
            }}
          />
        ) : null}
      </div>
      {view.z > 1.02 ? (
        <button className="sheet__zoom" title="Show the whole board" onClick={() => setView(WHOLE)}>
          {Math.round(view.z * 100)}%
        </button>
      ) : null}
    </div>
  );
}
