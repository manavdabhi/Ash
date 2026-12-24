// Tray: things you dropped on the island. Drag them back out to any app, or
// send them to your phone over your own Wi-Fi.

import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { Check, Copy, File, FileText, Folder, FolderOpen, Image, Link2, Smartphone, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { ShelfItem } from "@/bindings/ShelfItem";
import { api, isTauri } from "@/lib/backend";
import { bytes } from "@/lib/format";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { useList, useNow } from "../ui/hooks";

/** A small PNG preview for the native drag image. */
function dragIcon(img: HTMLImageElement | null): string {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1a1826";
  ctx.beginPath();
  ctx.roundRect(0, 0, 64, 64, 12);
  ctx.fill();
  if (img && img.complete && img.naturalWidth) {
    const s = Math.min(img.naturalWidth, img.naturalHeight);
    ctx.save();
    ctx.clip();
    ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, 64, 64);
    ctx.restore();
  }
  return c.toDataURL("image/png");
}

function ShelfTile({ item }: { item: ShelfItem }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const down = useRef<{ x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const native = !!item.path && item.kind !== "text" && item.kind !== "link";

  const onPointerDown = (e: RPointerEvent) => {
    if (native) down.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerMove = (e: RPointerEvent) => {
    const d = down.current;
    if (!d || !native || !isTauri) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return;
    down.current = null;
    api.setInternalDrag(true).catch(() => {});
    startDrag({ item: [item.path!], icon: dragIcon(imgRef.current) }, () => {
      api.setInternalDrag(false).catch(() => {});
    }).catch(() => api.setInternalDrag(false).catch(() => {}));
  };

  const Icon = item.kind === "folder" ? Folder : item.kind === "link" ? Link2 : item.kind === "text" ? FileText : item.kind === "image" ? Image : File;
  return (
    <motion.div
      layout
      className={`tile${item.exists ? "" : " tile--missing"}`}
      initial={{ opacity: 0, scale: 0.85 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6, rotate: -8 }}
      whileHover={{ y: -4 }}
      transition={{ type: "spring", stiffness: 420, damping: 26 }}
      title={item.path ?? item.text ?? item.name}
    >
      {/* Plain element for drag gestures (Motion owns onDragStart on motion.* elements). */}
      <div
        className="tile__grip"
        draggable={!native}
        onDragStart={(e) => {
          const text = item.text ?? item.name;
          e.dataTransfer.setData("text/plain", text);
          if (item.kind === "link") e.dataTransfer.setData("text/uri-list", text);
          api.setInternalDrag(true).catch(() => {});
        }}
        onDragEnd={() => api.setInternalDrag(false).catch(() => {})}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (down.current = null)}
        onDoubleClick={() => api.shelfReveal(item.id)}
      />
      <div className="tile__thumb">
        {item.thumb ? <img ref={imgRef} src={item.thumb} alt="" draggable={false} /> : <Icon size={22} />}
      </div>
      <div className="tile__name">{item.name}</div>
      <div className="tile__meta">{item.size != null ? bytes(item.size) : item.kind}</div>
      <div className="tile__actions">
        <button
          title="Copy"
          onClick={async (e) => {
            e.stopPropagation();
            if (await api.shelfCopy(item.id)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1200);
            }
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
        </button>
        {item.path || item.kind === "link" ? (
          <button
            title={item.kind === "link" ? "Open link" : "Show in Explorer"}
            onClick={(e) => {
              e.stopPropagation();
              api.shelfReveal(item.id);
            }}
          >
            <FolderOpen size={12} />
          </button>
        ) : null}
        <button
          title="Remove"
          onClick={(e) => {
            e.stopPropagation();
            api.shelfRemove(item.id);
          }}
        >
          <X size={12} />
        </button>
      </div>
    </motion.div>
  );
}

function Phone({ count }: { count: number }) {
  const share = useData((s) => s.phone);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(30_000);
  const start = () => {
    setError(null);
    api
      .phoneShare([])
      .then((phone) => useData.setState({ phone }))
      .catch((e) => setError(String(e)));
  };
  return (
    <div className="phone">
      <AnimatePresence mode="wait" initial={false}>
        {share?.active ? (
          <motion.div key="qr" className="phone__on" initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={touch}>
            <svg viewBox={`-2 -2 ${share.qrSize + 4} ${share.qrSize + 4}`} shapeRendering="crispEdges">
              <path d={share.qrPath} fill="#0a0a0f" />
            </svg>
            <div>
              <b>{share.downloads ? `Sent ${share.downloads}` : share.opened ? "Your phone is here" : "Scan with your phone"}</b>
              <small>Same Wi-Fi only · {Math.max(1, Math.round((share.expiresAt - now) / 60_000))} min left</small>
              <button className="pillbtn" onClick={() => api.phoneStop()}>
                Stop
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.div key="off" className="phone__off" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <span>
              <Smartphone size={13} /> Phone
            </span>
            <b>Your phone</b>
            <small className={error ? "is-err" : ""}>{error ?? "Scan a code, no app needed. It goes over your own Wi-Fi."}</small>
            <motion.button className="bbtn bbtn--big bbtn--white" whileTap={{ scale: 0.95 }} disabled={!count} onClick={start}>
              Send to phone
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function ShelfCard() {
  const items = useList(api.shelfList, useData((s) => s.shelfVersion));
  if (!items) return null;
  const size = items.reduce((n, i) => n + (i.size ?? 0), 0);
  return (
    <div className="shelfcard">
      <section>
        <div className="cardhead">
          <b>Tray</b>
          <small>{items.length ? `${items.length === 1 ? "1 thing" : `${items.length} things`}${size ? ` · ${bytes(size)}` : ""}` : ""}</small>
          {items.length ? (
            <button className="linkbtn" onClick={() => api.shelfClear()}>
              Clear all
            </button>
          ) : null}
        </div>
        {items.length === 0 ? (
          <div className="shelf__drop">
            <Image size={20} />
            <span>Drag files, links, text or images onto the island and they wait here.</span>
          </div>
        ) : (
          <div
            className="shelf__row hscroll"
            onWheel={(e) => {
              if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
            }}
          >
            <AnimatePresence initial={false}>
              {items.map((i) => (
                <ShelfTile key={i.id} item={i} />
              ))}
            </AnimatePresence>
          </div>
        )}
      </section>
      <Phone count={items.length} />
    </div>
  );
}
