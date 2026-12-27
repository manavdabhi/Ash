// Artboard: a whiteboard with markers, a greenboard and a blackboard with real
// chalk. As many boards as you like; one is saved as a picture, several
// together as one PDF.

import { ArrowUpRight, Check, Circle, Copy, Download, Eraser, FileText, Hand, Highlighter, ImagePlus, Images, Lamp, Minus, MousePointer2, PaintBucket, PenLine, Pencil, Play, Plus, Redo2, Square, Star, Trash2, Triangle, Type, Undo2, Wand2, X, type LucideIcon } from "lucide-react";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { render } from "@/board/draw";
import { boxOf, COLORS, colorOf, moved, SIZES, type Board, type BoardKind, type Paper, type ShapeKind, type Tool } from "@/board/model";
import { saveImage, savePdf } from "@/board/save";
import { Sheet } from "@/board/Sheet";
import { addBoard, bringBack, canRedo, canUndo, copyBoard, current, edit, flush, go, loadBoards, moveBoard, nextId, putPicture, removeBoard, setBoard, setKind, setPaper, sizeKey, take, undo, useDesk } from "@/board/store";
import { CardTools } from "../ui/CardTools";

const KINDS: [BoardKind, string][] = [
  ["white", "Whiteboard"],
  ["green", "Greenboard"],
  ["black", "Blackboard"],
];
const PAPERS: [Paper, string][] = [
  ["plain", "Plain"],
  ["grid", "Squares"],
  ["lines", "Lines"],
  ["dots", "Dots"],
];
const SHAPES: [ShapeKind, string, LucideIcon][] = [
  ["line", "Line", Minus],
  ["arrow", "Arrow", ArrowUpRight],
  ["rect", "Box", Square],
  ["ellipse", "Circle", Circle],
  ["triangle", "Triangle", Triangle],
  ["star", "Star", Star],
];

const Duster = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="M3 8.5h18v5H3z" />
    <path d="M4.5 13.5v4h15v-4M8 13.5v4M12 13.5v4M16 13.5v4" strokeWidth="1.5" />
    <path d="M7 8.5V6h10v2.5" />
  </svg>
);
const Chalk = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <path d="m16.2 3.2 4.6 4.6L11 17.6 6.4 13z" />
    <path d="m9.2 10.2 4.6 4.6" strokeWidth="1.4" />
    <path d="M3 21c2.5-2.4 4.4 1.2 7-.6s4.6 .6 7-.2" strokeLinecap="round" />
  </svg>
);

/** Tool, its name on a white and on a dark board, its key. */
const TOOLS: [Tool, string, string, string, (chalk: boolean) => ReactNode][] = [
  ["pen", "Marker", "Chalk", "P", (c) => (c ? <Chalk /> : <PenLine size={16} />)],
  ["fine", "Fine pen", "Sharp chalk", "F", () => <Pencil size={15} />],
  ["wide", "Highlighter", "Side of the chalk", "H", () => <Highlighter size={16} />],
  ["eraser", "Eraser", "Eraser", "E", () => <Eraser size={16} />],
  ["duster", "Duster", "Duster", "D", () => <Duster />],
  ["shape", "Shapes", "Shapes", "S", () => <Square size={15} />],
  ["text", "Text", "Text", "T", () => <Type size={16} />],
  ["select", "Move and resize", "Move and resize", "V", () => <MousePointer2 size={16} />],
  ["laser", "Laser pointer", "Laser pointer", "L", () => <Wand2 size={16} />],
];

async function addImage(f: Blob) {
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => no(r.error);
    r.readAsDataURL(f);
  });
  const img = new Image();
  img.src = url;
  await img.decode();
  // Large photos would make every save slow.
  const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  await putPicture(k === 1 && url.length < 1.5e6 ? url : c.toDataURL(f.type === "image/png" ? "image/png" : "image/jpeg", 0.9), c.width, c.height);
}

export function BoardCard() {
  const ready = useDesk((s) => s.ready);
  useEffect(() => {
    loadBoards();
    return flush;
  }, []);
  return ready ? <Desk /> : <div className="chat" />;
}

function Desk() {
  const board = useDesk(current)!;
  const tool = useDesk((s) => s.tool);
  const chosen = useDesk((s) => s.chosen);
  const gone = useDesk((s) => s.gone);
  useDesk((s) => s.steps);
  const [replay, setReplay] = useState(0);
  const [says, setSays] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const chalk = board.kind !== "white";

  useEffect(() => {
    if (!says) return;
    const t = window.setTimeout(() => setSays(null), 5000);
    return () => window.clearTimeout(t);
  }, [says]);
  useEffect(() => {
    if (!gone) return;
    const t = window.setTimeout(() => useDesk.setState({ gone: null }), 8000);
    return () => window.clearTimeout(t);
  }, [gone]);

  const save = async (how: () => Promise<string | null>) => {
    setSays("Saving…");
    try {
      const to = await how();
      setSays(to ? `Saved: ${to}` : null);
      if (to) useDesk.setState({ chosen: null });
    } catch (e) {
      setSays(String(e));
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, textarea")) return;
      const k = e.key.toLowerCase();
      const { picked } = useDesk.getState();
      const b = current()!;
      const stop = () => (e.preventDefault(), e.stopImmediatePropagation());
      if (e.ctrlKey || e.metaKey) {
        if (k === "z") (stop(), undo(e.shiftKey));
        else if (k === "y") (stop(), undo(true));
        else if (k === "s") (stop(), save(() => saveImage(b)));
        else if (k === "d" && picked) {
          stop();
          const i = b.items.find((x) => x.id === picked);
          if (i) {
            const c = { ...moved(i, 40, 40), id: nextId() };
            edit([...b.items, c]);
            useDesk.setState({ picked: c.id });
          }
        }
        return;
      }
      if (picked && (k === "delete" || k === "backspace")) {
        stop();
        edit(b.items.filter((i) => i.id !== picked));
        useDesk.setState({ picked: null });
      } else if (picked && k.startsWith("arrow")) {
        stop();
        const d = e.shiftKey ? 40 : 8;
        edit(b.items.map((i) => (i.id === picked ? moved(i, k === "arrowleft" ? -d : k === "arrowright" ? d : 0, k === "arrowup" ? -d : k === "arrowdown" ? d : 0) : i)));
      } else if (picked && k === "escape") (stop(), useDesk.setState({ picked: null }));
      else if (useDesk.getState().chosen && k === "escape") (stop(), useDesk.setState({ chosen: null }));
      else if (/^[1-4]$/.test(k)) {
        stop();
        setWidth(Number(k) - 1);
      } else if (k === "arrowleft" || k === "arrowright") {
        stop();
        const { boards } = useDesk.getState();
        const to = boards[boards.findIndex((x) => x.id === b.id) + (k === "arrowright" ? 1 : -1)];
        if (to) go(to.id);
      } else {
        const t = TOOLS.find(([, , , letter]) => letter.toLowerCase() === k);
        if (t) (stop(), take(t[0]));
      }
    };
    const paste = (e: ClipboardEvent) => {
      const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith("image/"));
      if (f) (e.preventDefault(), addImage(f).catch(() => setSays("That picture couldn't be read.")));
    };
    // Before Ash's own keys.
    window.addEventListener("keydown", key, true);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("paste", paste);
    };
  }, []);

  return (
    <div className="chat board">
      <header>
        <div className="kinds" role="group" aria-label="Board">
          {KINDS.map(([k, name]) => (
            <button key={k} className={`kind kind--${k}${k === board.kind ? " is-on" : ""}`} title={name} aria-label={name} aria-pressed={k === board.kind} onClick={() => setKind(k)}>
              <i />
              {k === board.kind ? <b>{name}</b> : null}
            </button>
          ))}
        </div>
        <button className="chip" title="What's printed on the board" onClick={() => setPaper(PAPERS[(PAPERS.findIndex(([p]) => p === board.paper) + 1) % PAPERS.length][0])}>
          {PAPERS.find(([p]) => p === board.paper)![1]}
        </button>
        <span className={`board__says${says ? " is-on" : ""}`}>{says}</span>
        <button className="icon-btn" title="Undo (Ctrl+Z)" disabled={!canUndo()} onClick={() => undo()}>
          <Undo2 size={15} />
        </button>
        <button className="icon-btn" title="Redo (Ctrl+Y)" disabled={!canRedo()} onClick={() => undo(true)}>
          <Redo2 size={15} />
        </button>
        <button className="icon-btn" title="Wipe the whole board" disabled={!board.items.length} onClick={() => edit([])}>
          <Trash2 size={14} />
        </button>
        <i className="board__gap" />
        <button className="icon-btn" title="Put a picture on it (or Ctrl+V)" onClick={() => file.current?.click()}>
          <ImagePlus size={15} />
        </button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) addImage(f).catch(() => setSays("That picture couldn't be read."));
        }} />
        <button className={`icon-btn${replay ? " is-on" : ""}`} title="Watch it being drawn" disabled={!board.items.length} onClick={() => setReplay(replay ? 0 : Date.now())}>
          <Play size={14} />
        </button>
        <button className="chip" title="Save this board as an image (Ctrl+S)" onClick={() => save(() => saveImage(board))}>
          <Download size={12} /> Image
        </button>
        <button className={`chip${chosen ? " is-on" : ""}`} title="Choose boards to save together" onClick={() => useDesk.setState({ chosen: chosen ? null : [board.id] })}>
          <FileText size={12} /> PDF
        </button>
        <CardTools />
      </header>
      <div className="board__body">
        <nav className="board__tools" aria-label="Tools">
          {TOOLS.map(([t, white, dark, key, icon]) => (
            <button key={t} className={`btool${t === tool ? " is-on" : ""}`} title={`${chalk ? dark : white} (${key})`} aria-label={chalk ? dark : white} aria-pressed={t === tool} onClick={() => take(t)}>
              {icon(chalk)}
            </button>
          ))}
        </nav>
        <div className="board__mid">
          <div className="board__place">
            <Sheet replay={replay} onReplayed={() => setReplay(0)} />
          </div>
          <Ledge kind={board.kind} />
        </div>
        <Strip onSave={(all) => save(() => savePdf(all))} />
      </div>
      {gone ? (
        <div className="board__gone">
          “{gone.board.name}” is gone.
          <button onClick={bringBack}>Bring it back</button>
        </div>
      ) : null}
    </div>
  );
}

const setWidth = (n: number) => useDesk.setState((s) => ({ width: { ...s.width, [sizeKey(s.tool)]: n } }));

/** Under the board, where the chalk lies: colours and widths. */
function Ledge({ kind }: { kind: BoardKind }) {
  const s = useDesk();
  const { tool, color, shape, fill, picked } = s;
  const inks = ["pen", "fine", "wide", "shape", "text", "select"].includes(tool);
  const widths = !["select", "laser"].includes(tool);
  const key = sizeKey(tool);
  const item = tool === "select" ? current()?.items.find((i) => i.id === picked) : undefined;
  const paint = (c: string) => {
    useDesk.setState({ color: c });
    if (item && item.t !== "image") edit(current()!.items.map((i) => (i.id === item.id ? { ...i, color: c } : i) as typeof i));
  };
  if (tool === "laser") return <div className="ledge ledge--say">Point at things: the light fades by itself, nothing stays on the board.</div>;
  if (tool === "select" && !item) return <div className="ledge ledge--say">Click something to move it, resize it at its corner, recolour or delete it.</div>;
  return (
    <div className={`ledge ledge--${kind}`}>
      {tool === "shape" ? (
        <div className="ledge__set">
          {SHAPES.map(([k, name, Icon]) => (
            <button key={k} className={`btool btool--s${k === shape ? " is-on" : ""}`} title={name} aria-pressed={k === shape} onClick={() => useDesk.setState({ shape: k })}>
              <Icon size={14} />
            </button>
          ))}
          <button className={`btool btool--s${fill ? " is-on" : ""}`} title="Filled" aria-pressed={fill} onClick={() => useDesk.setState({ fill: !fill })}>
            <PaintBucket size={14} />
          </button>
        </div>
      ) : null}
      {inks && item?.t !== "image" ? (
        <div className="ledge__set">
          {Object.keys(COLORS).map((c) => (
            <button key={c} className={`stick${c === color ? " is-on" : ""}`} style={{ "--c": colorOf(c, kind) } as React.CSSProperties} title={c === "ink" ? (kind === "white" ? "black" : "white") : c} aria-label={c} aria-pressed={c === color} onClick={() => paint(c)} />
          ))}
          <label className={`stick stick--own${color.startsWith("#") ? " is-on" : ""}`} style={color.startsWith("#") ? ({ "--c": color } as React.CSSProperties) : undefined} title="Any colour">
            <input type="color" value={color.startsWith("#") ? color : "#8b5cf6"} onChange={(e) => paint(e.target.value)} />
          </label>
        </div>
      ) : null}
      {widths ? (
        <div className="ledge__set">
          {SIZES[key].map((_, n) => (
            <button key={n} className={`btool btool--s${n === s.width[key] ? " is-on" : ""}`} title={`Size ${n + 1} (${n + 1})`} aria-pressed={n === s.width[key]} onClick={() => setWidth(n)}>
              {tool === "text" ? <b style={{ fontSize: 9 + n * 3 }}>A</b> : <i className="dot" style={{ width: 4 + n * 4, height: 4 + n * 4 }} />}
            </button>
          ))}
        </div>
      ) : null}
      {item ? (
        <div className="ledge__set">
          <button className="chip" onClick={() => (edit(current()!.items.filter((i) => i.id !== item.id)), useDesk.setState({ picked: null }))}>
            <Trash2 size={12} /> Delete
          </button>
          <button
            className="chip"
            title="Ctrl+D"
            onClick={() => {
              const b = boxOf(item);
              const c = { ...moved(item, Math.min(60, 1900 - b.x - b.w), 50), id: nextId() };
              edit([...current()!.items, c]);
              useDesk.setState({ picked: c.id });
            }}
          >
            <Copy size={12} /> Copy
          </button>
        </div>
      ) : (
        <span className="ledge__tip">{["pen", "fine", "wide"].includes(tool) ? <><Hand size={11} /> Hold still at the end: it becomes a clean line, box or circle</> : tool === "duster" && kind !== "white" ? <><Lamp size={11} /> Leaves a little dust, like the real one</> : null}</span>
      )}
    </div>
  );
}

const thumbs = new Map<string, string>();

const Thumb = memo(function Thumb({ board }: { board: Board }) {
  const key = `${board.id}|${board.updatedAt}`;
  const [src, setSrc] = useState(thumbs.get(key) ?? "");
  useEffect(() => {
    if (thumbs.has(key)) return setSrc(thumbs.get(key)!);
    let gone = false;
    // Once the hand rests.
    const t = window.setTimeout(async () => {
      const url = (await render(board, 440)).toDataURL("image/jpeg", 0.8);
      for (const k of thumbs.keys()) if (k.startsWith(`${board.id}|`)) thumbs.delete(k);
      thumbs.set(key, url);
      if (!gone) setSrc(url);
    }, 260);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [key]);
  return src ? <img src={src} alt="" draggable={false} /> : <span className={`thumb--${board.kind}`} />;
});

/** All boards. */
function Strip({ onSave }: { onSave: (all: Board[]) => void }) {
  const boards = useDesk((s) => s.boards);
  const at = useDesk((s) => s.at);
  const chosen = useDesk((s) => s.chosen);
  const [naming, setNaming] = useState<string | null>(null);
  const drag = useRef<string | null>(null);
  const on = useRef<HTMLDivElement>(null);
  useEffect(() => {
    on.current?.querySelector(".is-on")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const tick = (id: string) => useDesk.setState((s) => ({ chosen: s.chosen!.includes(id) ? s.chosen!.filter((c) => c !== id) : [...s.chosen!, id] }));
  return (
    <aside className="strip">
      {chosen ? (
        <div className="strip__save">
          <button className="chip chip--go" disabled={!chosen.length} onClick={() => onSave(boards.filter((b) => chosen.includes(b.id)))}>
            <FileText size={12} /> {chosen.length === 1 ? "Save 1 board" : `Save ${chosen.length} boards`}
          </button>
          <button className="linkbtn" onClick={() => useDesk.setState({ chosen: chosen.length === boards.length ? [] : boards.map((b) => b.id) })}>
            {chosen.length === boards.length ? "None" : "All of them"}
          </button>
        </div>
      ) : null}
      <div className="strip__list" ref={on}>
        {boards.map((b, n) => {
          const ticked = !!chosen?.includes(b.id);
          return (
            <div
              key={b.id}
              className={`strip__one${b.id === at ? " is-on" : ""}${ticked ? " is-ticked" : ""}`}
              draggable={naming !== b.id}
              onDragStart={(e) => {
                drag.current = b.id;
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (drag.current && drag.current !== b.id) moveBoard(drag.current, n);
              }}
              onDragEnd={() => (drag.current = null)}
            >
              <button title={b.name} onClick={() => (chosen ? tick(b.id) : go(b.id))}>
                <Thumb board={b} />
                {chosen ? <i className="tick">{ticked ? <Check size={11} strokeWidth={3} /> : null}</i> : null}
              </button>
              {naming === b.id ? (
                <input
                  autoFocus
                  defaultValue={b.name}
                  maxLength={60}
                  onBlur={(e) => (setBoard({ name: e.target.value.trim() || b.name }), setNaming(null))}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
                  }}
                />
              ) : (
                <small title="Double-click to rename" onDoubleClick={() => (go(b.id), setNaming(b.id))}>
                  {b.name}
                </small>
              )}
              {chosen ? null : (
                <span className="strip__do">
                  <button title="Make a copy" onClick={() => copyBoard(b.id)}>
                    <Images size={11} />
                  </button>
                  <button title="Throw away" onClick={() => removeBoard(b.id)}>
                    <X size={11} />
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <button className="strip__add" title="A new board" onClick={() => addBoard()}>
        <Plus size={15} /> Board
      </button>
    </aside>
  );
}
