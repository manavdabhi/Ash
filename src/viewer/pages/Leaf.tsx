// One page: its picture at the right sharpness, letters and form fields over
// it, and what you draw on it.

import { memo, useEffect, useRef, useState, type PointerEvent as RPointer } from "react";
import type { Place, Size } from "./layout";
import { beside, usePages, type Leaf, type Note, type PagesRoom } from "./room";
import { inkPath } from "./save";
import type { Links } from "./source";

/** One at a time, the nearest first: scrolling fast must stay smooth. */
const queue: { near: number; run: () => Promise<void>; off: AbortSignal }[] = [];
let working = 0;
async function work() {
  if (working >= 2) return;
  working++;
  while (queue.length) {
    queue.sort((a, b) => a.near - b.near);
    const job = queue.shift()!;
    if (!job.off.aborted) await job.run().catch(() => {});
  }
  working--;
}

const MOST = 16_000_000;

export const LeafView = memo(function LeafView({ room, leaf, place, size, near, links, onCut }: { room: PagesRoom; leaf: Leaf; place: Place; size: Size; near: number; links: Links; onCut: (c: { leaf: Leaf; box: [number, number, number, number]; at: DOMRect }) => void }) {
  const paper = useRef<HTMLDivElement>(null);
  const letters = useRef<HTMLDivElement>(null);
  const fields = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"wait" | "here" | "broken">("wait");
  const how = useRef(near);
  how.current = near;
  const src = room.sources[leaf.from];
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const sharp = Math.min(place.k * dpr, Math.sqrt(MOST / (size.w * size.h)));

  // Drawn once the size rests; until then the old picture is stretched.
  useEffect(() => {
    const off = new AbortController();
    const t = window.setTimeout(
      () => {
        queue.push({
          near: how.current,
          off: off.signal,
          run: async () => {
            try {
              const c = await src.draw(leaf.page, sharp, leaf.rot, off.signal);
              if (off.signal.aborted) return;
              paper.current?.replaceChildren(c);
              setState("here");
              if (src.dress && letters.current && fields.current) {
                await src.dress(leaf.page, place.k, leaf.rot, letters.current, fields.current, links);
                if (!off.signal.aborted) letters.current?.dispatchEvent(new CustomEvent("dressed", { bubbles: true }));
              }
            } catch (e) {
              if (!off.signal.aborted && (e as Error).name !== "RenderingCancelledException") setState((s) => (s === "wait" ? "broken" : s));
            }
          },
        });
        work();
      },
      paper.current?.firstChild ? 180 : 0,
    );
    return () => {
      off.abort();
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaf.page, leaf.rot, Math.round(sharp * 200), src]);

  return (
    <div className={`leaf${place.odd ? " is-odd" : ""}${state === "wait" ? " is-wait" : ""}`} data-leaf={leaf.key} style={{ transform: `translate(${place.left}px, ${place.top}px)`, width: place.w, height: place.h }}>
      <div className="leaf__in">
        <div className="leaf__paper" ref={paper} />
        {state === "broken" ? <span className="leaf__broken">This page can't be drawn</span> : null}
        {src.dress ? (
          <>
            <div className="textLayer" ref={letters} />
            <div className="annotationLayer" ref={fields} />
          </>
        ) : null}
        <Notes room={room} leaf={leaf} size={size} k={place.k} onCut={onCut} />
      </div>
    </div>
  );
});

function Notes({ room, leaf, size, k, onCut }: { room: PagesRoom; leaf: Leaf; size: Size; k: number; onCut: Parameters<typeof LeafView>[0]["onCut"] }) {
  const notes = usePages(room, (s) => s.notes[leaf.key]);
  const tool = usePages(room, (s) => s.tool);
  const [live, setLive] = useState<Note | null>(null);
  const [box, setBox] = useState<[number, number, number, number] | null>(null);
  const [words, setWords] = useState<Extract<Note, { t: "text" }> | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const from = useRef<[number, number] | null>(null);
  // `size` is as it's shown; notes are kept as the page was before you turned it.
  const own = leaf.rot % 180 ? { w: size.h, h: size.w } : size;
  const turn = { 0: "", 90: `translate(${own.h} 0) rotate(90)`, 180: `translate(${own.w} ${own.h}) rotate(180)`, 270: `translate(0 ${own.w}) rotate(270)` }[leaf.rot];
  const at = (e: { clientX: number; clientY: number }): [number, number] => {
    const b = svg.current!.getBoundingClientRect();
    return before(((e.clientX - b.left) / b.width) * size.w, ((e.clientY - b.top) / b.height) * size.h);
  };
  const before = (x: number, y: number): [number, number] => {
    if (leaf.rot === 90) return [y, own.h - x];
    if (leaf.rot === 180) return [own.w - x, own.h - y];
    if (leaf.rot === 270) return [own.w - y, x];
    return [x, y];
  };
  const shown = (x: number, y: number): [number, number] => {
    if (leaf.rot === 90) return [own.h - y, x];
    if (leaf.rot === 180) return [own.w - x, own.h - y];
    if (leaf.rot === 270) return [y, own.w - x];
    return [x, y];
  };
  // Pages can be tiny or huge: pens go by how it looks, not by its points.
  const unit = own.w / 600;

  const finish = () => {
    if (!words) return;
    const text = words.text.trimEnd();
    if (text) room.note(leaf.key, { ...words, text });
    else if (notes?.some((n) => n.id === words.id)) room.unnote(leaf.key, words.id);
    setWords(null);
  };
  const down = (e: RPointer) => {
    if (e.button !== 0) return;
    if (words) return finish();
    const [x, y] = at(e);
    const s = room.get();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "pen" || tool === "mark") {
      const wide = tool === "mark";
      setLive({ t: "ink", id: room.id(), color: s.color, size: (wide ? 14 : s.size) * unit, wide, pts: [x, y, 0.5] });
    } else if (tool === "note") {
      e.preventDefault();
      const [vx, vy] = shown(x, y);
      const [tx, ty] = before(vx, vy - 9 * unit);
      setWords({ t: "text", id: room.id(), color: s.color, size: 15 * unit, x: tx, y: ty, up: leaf.rot, text: "" });
    } else if (tool === "cut") {
      from.current = [e.clientX, e.clientY];
    } else if (tool === "rub") rub(x, y);
  };
  const rub = (x: number, y: number) => {
    const near = 9 * unit;
    const hit = [...(room.get().notes[leaf.key] ?? [])].reverse().find((n) => {
      if (n.t === "mark") return n.rects.some(([a, b, w, h]) => x > a && x < a + w && y > b && y < b + h);
      if (n.t === "text") {
        const lines = n.text.split("\n");
        const [dx, dy] = beside({ x: 0, y: 0, up: -n.up }, x - n.x, y - n.y);
        return dx > 0 && dx < n.size * 0.55 * Math.max(...lines.map((l) => l.length)) && dy > 0 && dy < n.size * 1.3 * lines.length;
      }
      for (let i = 0; i < n.pts.length; i += 3) if (Math.hypot(n.pts[i] - x, n.pts[i + 1] - y) < near + n.size / 2) return true;
      return false;
    });
    if (hit) room.unnote(leaf.key, hit.id);
  };
  const move = (e: RPointer) => {
    const [x, y] = at(e);
    if (live?.t === "ink") {
      const p = live.pts;
      if (Math.hypot(p[p.length - 3] - x, p[p.length - 2] - y) < 0.7 * unit) return;
      const pts = e.shiftKey ? [...p.slice(0, 3), x, y, 0.5] : [...p, x, y, e.pointerType === "pen" ? e.pressure : 0.5];
      setLive({ ...live, pts });
    } else if (from.current) {
      const b = svg.current!.getBoundingClientRect();
      const X = [from.current[0], e.clientX].map((v) => Math.max(0, Math.min(1, (v - b.left) / b.width)) * size.w);
      const Y = [from.current[1], e.clientY].map((v) => Math.max(0, Math.min(1, (v - b.top) / b.height)) * size.h);
      setBox([Math.min(...X), Math.min(...Y), Math.abs(X[1] - X[0]), Math.abs(Y[1] - Y[0])]);
    } else if (tool === "rub" && e.buttons & 1) rub(x, y);
  };
  const up = () => {
    if (live) {
      if (live.t === "ink" && live.pts.length === 3) live.pts.push(live.pts[0] + 0.3 * unit, live.pts[1], 0.5);
      room.note(leaf.key, live);
      setLive(null);
    }
    if (from.current) {
      from.current = null;
      if (box && box[2] * k > 8 && box[3] * k > 8) onCut({ leaf, box, at: svg.current!.querySelector(".leaf__cut")!.getBoundingClientRect() });
      setBox(null);
    }
  };
  const all = live ? [...(notes ?? []), live] : (notes ?? []);
  return (
    <>
      <svg ref={svg} className={`leaf__notes is-${tool}`} viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <g transform={turn}>
          {all.map((n) => {
            if (n.id === words?.id) return null;
            if (n.t === "mark") return n.rects.map(([x, y, w, h], i) => <rect key={`${n.id}.${i}`} x={x} y={y} width={w} height={h} fill={n.color} opacity={0.45} style={{ mixBlendMode: "multiply" }} />);
            if (n.t === "ink") return <path key={n.id} d={inkPath(n)} fill={n.color} opacity={n.wide ? 0.4 : 1} style={n.wide ? { mixBlendMode: "multiply" } : undefined} />;
            return (
              <text key={n.id} x={n.x} y={n.y} transform={n.up ? `rotate(${-n.up} ${n.x} ${n.y})` : undefined} fontSize={n.size} fill={n.color} fontFamily='"Segoe UI", Helvetica, sans-serif' className="leaf__words" onPointerDown={tool === "note" ? (e) => (e.stopPropagation(), e.preventDefault(), setWords(n)) : undefined}>
                {n.text.split("\n").map((l, i) => (
                  <tspan key={i} x={n.x} y={n.y + (i * 1.3 + 1.02) * n.size}>
                    {l}
                  </tspan>
                ))}
              </text>
            );
          })}
        </g>
        {box ? <rect className="leaf__cut" x={box[0]} y={box[1]} width={box[2]} height={box[3]} vectorEffect="non-scaling-stroke" /> : null}
      </svg>
      {words ? (
        <textarea
          className="leaf__type"
          autoFocus
          spellCheck={false}
          rows={words.text.split("\n").length}
          cols={Math.max(6, ...words.text.split("\n").map((l) => l.length + 2))}
          value={words.text}
          style={{ left: shown(words.x, words.y)[0] * k, top: shown(words.x, words.y)[1] * k, transform: leaf.rot === words.up ? undefined : `rotate(${leaf.rot - words.up}deg)`, transformOrigin: "0 0", fontSize: words.size * k, color: words.color }}
          onChange={(e) => setWords({ ...words, text: e.target.value })}
          onBlur={finish}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || (e.key === "Enter" && e.ctrlKey)) finish();
          }}
        />
      ) : null}
    </>
  );
}
