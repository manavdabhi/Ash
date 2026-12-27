// Pictures: look closely, turn, crop, brighten, and save.

import { Brush, ChevronLeft, ChevronRight, Contrast, Crop, FlipHorizontal2, RotateCcw, RotateCw, SlidersHorizontal, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointer } from "react";
import { putPicture } from "@/board/store";
import { api } from "@/lib/backend";
import { showModule } from "@/overlay/controller";
import { DRAWS } from "./kinds";
import { Dock, Pop, Sep, Tool, useKeys } from "./parts";
import { bytesOf, dirty, mark, replace, say, type Doc, type Room } from "./store";
import { typeOf } from "./zip";

interface Look {
  rot: number;
  flip: boolean;
  light: number;
  contrast: number;
  color: number;
  /** Part of the picture as it's turned now, 0–1. */
  crop: [number, number, number, number];
}
const PLAIN: Look = { rot: 0, flip: false, light: 100, contrast: 100, color: 100, crop: [0, 0, 1, 1] };

class PictureRoom implements Room {
  look = PLAIN;
  back: Look[] = [];
  save?: () => Promise<Uint8Array>;
  saveExt?: string;
  constructor(
    readonly doc: Doc,
    readonly img: HTMLImageElement,
    readonly url: string,
    /** Windows drew it; the file itself is left alone. */
    readonly borrowed: boolean,
  ) {
    const e = doc.info.ext;
    // What can't be written as it was becomes a PNG.
    this.saveExt = ["png", "jpg", "jpeg", "jfif", "webp"].includes(e) && !borrowed ? undefined : "png";
    this.save = async () => {
      const c = this.draw();
      const type = this.saveExt ? "image/png" : typeOf(doc.info.name);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.94));
      if (!blob) throw new Error("The picture is too large to write.");
      return new Uint8Array(await blob.arrayBuffer());
    };
  }
  again = true;
  draw(): HTMLCanvasElement {
    const l = this.look;
    const [iw, ih] = [this.img.naturalWidth || 1024, this.img.naturalHeight || 1024];
    const [w, h] = l.rot % 180 ? [ih, iw] : [iw, ih];
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * l.crop[2]));
    c.height = Math.max(1, Math.round(h * l.crop[3]));
    const g = c.getContext("2d")!;
    g.filter = `brightness(${l.light}%) contrast(${l.contrast}%) saturate(${l.color}%)`;
    g.translate(w / 2 - w * l.crop[0], h / 2 - h * l.crop[1]);
    if (l.flip) g.scale(-1, 1);
    g.rotate((l.rot * Math.PI) / 180);
    g.drawImage(this.img, -iw / 2, -ih / 2, iw, ih);
    return c;
  }
  close() {
    URL.revokeObjectURL(this.url);
  }
}

export async function open(doc: Doc): Promise<Room> {
  const own = DRAWS.has(doc.info.ext);
  const read = async (windows: boolean) => {
    const b = windows ? new Uint8Array(await api.filePicture(doc.info.id)) : await bytesOf(doc.info);
    const url = URL.createObjectURL(new Blob([b as BlobPart], { type: windows ? "image/png" : typeOf(doc.info.name) }));
    const img = new Image();
    img.src = url;
    await img.decode();
    return new PictureRoom(doc, img, url, windows);
  };
  if (own) return read(false);
  return read(true).catch(() => {
    throw new Error("Neither Ash nor Windows can draw this kind of picture. For photos from phones (.heic), Microsoft's free “HEIF Image Extensions” help.");
  });
}

export function View({ doc, room }: { doc: Doc; room: PictureRoom }) {
  const [look, setLook] = useState(room.look);
  const [cut, setCut] = useState<[number, number, number, number] | null>(null);
  const [cutting, setCutting] = useState(false);
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 1, h: 1 });
  const hold = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const put = (p: Partial<Look>, quiet = false) => {
    if (!quiet) room.back.push(room.look);
    room.look = { ...room.look, ...p };
    setLook(room.look);
    dirty(doc.key);
  };

  useEffect(() => {
    const el = host.current!;
    const o = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    o.observe(el);
    const c = document.createElement("canvas");
    const k = Math.min(1, 220 / room.img.naturalWidth);
    c.width = Math.max(1, room.img.naturalWidth * k);
    c.height = Math.max(1, Math.min(300, room.img.naturalHeight * k));
    c.getContext("2d")!.drawImage(room.img, 0, 0, c.width, room.img.naturalHeight * k);
    mark(doc.key, undefined, 0, c.toDataURL("image/jpeg", 0.75));
    return () => o.disconnect();
  }, [doc.key, room]);

  const [iw, ih] = [room.img.naturalWidth || 1024, room.img.naturalHeight || 1024];
  const [tw, th] = look.rot % 180 ? [ih, iw] : [iw, ih];
  const [w, h] = [tw * look.crop[2], th * look.crop[3]];
  const fit = Math.min((box.w - 24) / w, (box.h - 24) / h, 4);
  const k = fit * view.z;

  useEffect(() => {
    const c = canvas.current!;
    const d = room.draw();
    c.width = d.width;
    c.height = d.height;
    c.getContext("2d")!.drawImage(d, 0, 0);
  }, [room, look]);

  const zoom = useCallback((f: number, cx = 0, cy = 0) => setView((v) => {
    const z = Math.max(1, Math.min(40, v.z * f));
    return z === 1 ? { z, x: 0, y: 0 } : { z, x: cx - ((cx - v.x) * z) / v.z, y: cy - ((cy - v.y) * z) / v.z };
  }), []);
  useEffect(() => {
    const el = host.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const b = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY / 350), e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [zoom]);

  const step = async (by: number) => {
    const n = await api.fileNext(doc.info.id, by, false).catch(() => null);
    if (n) replace(doc.key, n);
    else say(by > 0 ? "That was the last picture in this folder" : "That's the first picture in this folder");
  };
  const at = (e: RPointer): [number, number] => {
    const b = canvas.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))];
  };
  const start = useRef<[number, number]>([0, 0]);
  const done = () => {
    if (cut && cut[2] > 0.01 && cut[3] > 0.01) {
      const [x, y, cw, ch] = look.crop;
      put({ crop: [x + cut[0] * cw, y + cut[1] * ch, cw * cut[2], ch * cut[3]] });
      setView({ z: 1, x: 0, y: 0 });
    }
    setCut(null);
    setCutting(false);
  };
  const turn = (by: number) => {
    const [x, y, cw, ch] = look.crop;
    put({ rot: (look.rot + by + 360) % 360, crop: by > 0 ? [1 - y - ch, x, ch, cw] : [y, 1 - x - cw, ch, cw] });
  };
  const undo = () => {
    const l = room.back.pop();
    if (!l) return;
    room.look = l;
    setLook(l);
    dirty(doc.key, room.back.length > 0);
  };
  useKeys((e, key) => {
    if (e.ctrlKey || e.metaKey) return key === "z" ? (undo(), true) : false;
    if (key === "arrowright" || key === "arrowleft") return step(key === "arrowright" ? 1 : -1), true;
    if (key === "r") return turn(e.shiftKey ? -90 : 90), true;
    if (key === "c") return setCutting(!cutting), setCut(null), true;
    if (key === "enter" && cutting) return done(), true;
    if (key === "escape" && cutting) return setCutting(false), setCut(null), true;
    if (key === "+" || key === "=") return zoom(1.3), true;
    if (key === "-") return zoom(1 / 1.3), true;
    if (key === "0") return setView({ z: 1, x: 0, y: 0 }), true;
    return /^[a-z0-9]$/.test(key);
  });
  const slider = (name: string, key: "light" | "contrast" | "color") => (
    <label className="vslide" key={key}>
      {name}
      <input type="range" min={key === "color" ? 0 : 40} max={200} value={look[key]} onPointerDown={() => room.back.push(room.look)} onChange={(e) => put({ [key]: Number(e.target.value) }, true)} />
      <small>{look[key]}%</small>
    </label>
  );
  return (
    <div className="vroom picture">
      <div
        className={`picture__room no-slide${cutting ? " is-cut" : view.z > 1 ? " is-grab" : ""}`}
        ref={host}
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          if (cutting) {
            start.current = at(e);
            setCut([...start.current, 0, 0]);
          } else hold.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
        }}
        onPointerMove={(e) => {
          if (cutting && cut && e.buttons & 1) {
            const [a, b] = start.current;
            const [x, y] = at(e);
            setCut([Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)]);
          } else if (hold.current && view.z > 1) setView((v) => ({ ...v, x: hold.current!.vx + e.clientX - hold.current!.x, y: hold.current!.vy + e.clientY - hold.current!.y }));
        }}
        onPointerUp={() => (hold.current = null)}
        onDoubleClick={() => setView(view.z > 1 ? { z: 1, x: 0, y: 0 } : { z: Math.max(2, 1 / fit), x: 0, y: 0 })}
      >
        <div className="picture__at" style={{ width: w * k, height: h * k, transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px)` }}>
          <canvas ref={canvas} style={{ imageRendering: k > 3 ? "pixelated" : undefined }} />
          {cut ? <i className="picture__cut" style={{ left: `${cut[0] * 100}%`, top: `${cut[1] * 100}%`, width: `${cut[2] * 100}%`, height: `${cut[3] * 100}%` }} /> : null}
        </div>
      </div>
      {cutting ? (
        <div className="bubble bubble--top">
          {cut && cut[2] > 0.01 ? (
            <>
              <span>
                {Math.round(w * cut[2])} × {Math.round(h * cut[3])}
              </span>
              <button onClick={done}>Crop</button>
            </>
          ) : (
            <span>Drag over what you want to keep</span>
          )}
          <button onClick={() => (setCutting(false), setCut(null))}>Cancel</button>
        </div>
      ) : null}
      <Dock busy={cutting}>
        <Tool title="The one before (←)" onClick={() => step(-1)}>
          <ChevronLeft size={16} />
        </Tool>
        <Tool title="The next (→)" onClick={() => step(1)}>
          <ChevronRight size={16} />
        </Tool>
        <Sep />
        <Tool title="Smaller (−)" onClick={() => zoom(1 / 1.3)}>
          −
        </Tool>
        <Tool wide title="Fit (0)" onClick={() => setView({ z: 1, x: 0, y: 0 })}>
          {Math.round(k * 100)}%
        </Tool>
        <Tool title="Larger (+)" onClick={() => zoom(1.3)}>
          +
        </Tool>
        <Sep />
        <Tool title="Turn left (Shift R)" onClick={() => turn(-90)}>
          <RotateCcw size={15} />
        </Tool>
        <Tool title="Turn right (R)" onClick={() => turn(90)}>
          <RotateCw size={15} />
        </Tool>
        <Tool title="Mirror" onClick={() => put({ flip: !look.flip, crop: [1 - look.crop[0] - look.crop[2], look.crop[1], look.crop[2], look.crop[3]] })}>
          <FlipHorizontal2 size={15} />
        </Tool>
        <Tool on={cutting} title="Crop (C)" onClick={() => (setCutting(!cutting), setCut(null))}>
          <Crop size={15} />
        </Tool>
        <Pop title="Light and colour" on={look.light !== 100 || look.contrast !== 100 || look.color !== 100} label={<SlidersHorizontal size={14} />}>
          {() => (
            <>
              {slider("Light", "light")}
              {slider("Contrast", "contrast")}
              {slider("Colour", "color")}
              <button className="vrow" onClick={() => put({ color: look.color ? 0 : 100 })}>
                <Contrast size={14} />
                <span>Black and white</span>
              </button>
            </>
          )}
        </Pop>
        {room.back.length ? (
          <Tool title="Undo (Ctrl Z)" onClick={undo}>
            <Undo2 size={14} />
          </Tool>
        ) : null}
        <Sep />
        <Tool
          title="Draw on it (Artboard)"
          onClick={async () => {
            const c = room.draw();
            await putPicture(c.toDataURL("image/jpeg", 0.92), c.width, c.height, true);
            showModule("board");
          }}
        >
          <Brush size={15} />
        </Tool>
        <span className="vdock__say">
          {Math.round(w)} × {Math.round(h)}
        </span>
      </Dock>
    </div>
  );
}
