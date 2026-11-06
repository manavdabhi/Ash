// Shelf (things you dropped on the pill) and Clipboard history, as two tabs.
// Shelf items drag back out to any app; clipboard entries copy on click.

import { startDrag } from "@crabnebula/tauri-plugin-drag";
import { Check, Clipboard, Copy, File, FileText, Folder, FolderOpen, Image, Link2, Pin, PinOff, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { ClipItem } from "@/bindings/ClipItem";
import type { ShelfItem } from "@/bindings/ShelfItem";
import { api, isTauri } from "@/lib/backend";
import { ago, bytes } from "@/lib/format";
import { useData } from "@/store/data";
import { useUi } from "@/store/ui";

function useList<T>(fetch: () => Promise<T[]>, version: number): T[] {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    let alive = true;
    fetch()
      .then((v) => alive && setItems(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  return items;
}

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
      exit={{ opacity: 0, scale: 0.85 }}
      transition={{ type: "spring", stiffness: 420, damping: 30 }}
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

function ShelfTab() {
  const version = useData((s) => s.shelfVersion);
  const items = useList(api.shelfList, version);
  if (items.length === 0) {
    return (
      <div className="empty">
        <Image size={20} />
        <span>Drag files, links, text or images onto the pill to keep them here.</span>
      </div>
    );
  }
  return (
    <div className="shelf">
      <div className="shelf__row">
        <AnimatePresence initial={false}>
          {items.map((i) => (
            <ShelfTile key={i.id} item={i} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function ClipRow({ item }: { item: ClipItem }) {
  const [copied, setCopied] = useState(false);
  const Icon = item.kind === "link" ? Link2 : item.kind === "files" ? File : item.kind === "image" ? Image : FileText;
  return (
    <motion.div
      layout
      className={`clip${item.pinned ? " clip--pinned" : ""}`}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 20 }}
      transition={{ type: "spring", stiffness: 480, damping: 36 }}
      onClick={async () => {
        if (await api.clipboardCopy(item.id)) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1100);
        }
      }}
      title="Click to copy again"
    >
      <span className="clip__lead">
        {item.kind === "color" && item.color ? (
          <span className="swatch" style={{ background: item.color }} />
        ) : item.thumb ? (
          <img src={item.thumb} alt="" />
        ) : (
          <Icon size={14} />
        )}
      </span>
      <span className="clip__text">
        <span className="clip__preview">{item.kind === "color" ? item.color : item.preview}</span>
        <span className="clip__meta">
          {copied ? "Copied" : [item.sourceApp?.replace(/\.exe$/i, ""), ago(item.createdAt)].filter(Boolean).join(" · ")}
        </span>
      </span>
      <span className="clip__actions">
        <button
          title={item.pinned ? "Unpin" : "Pin"}
          onClick={(e) => {
            e.stopPropagation();
            api.clipboardPin(item.id, !item.pinned);
          }}
        >
          {item.pinned ? <PinOff size={12} /> : <Pin size={12} />}
        </button>
        <button
          title="Delete"
          onClick={(e) => {
            e.stopPropagation();
            api.clipboardDelete(item.id);
          }}
        >
          <Trash2 size={12} />
        </button>
      </span>
    </motion.div>
  );
}

function ClipboardTab() {
  const version = useData((s) => s.clipVersion);
  const items = useList(api.clipboardList, version);
  if (items.length === 0) {
    return (
      <div className="empty">
        <Clipboard size={20} />
        <span>Things you copy show up here. History stays on this PC.</span>
      </div>
    );
  }
  return (
    <div className="cliplist">
      <AnimatePresence initial={false}>
        {items.map((i) => (
          <ClipRow key={i.id} item={i} />
        ))}
      </AnimatePresence>
    </div>
  );
}

export function ShelfCard() {
  const tab = useUi((s) => s.shelfTab);
  const set = useUi((s) => s.set);
  return (
    <div className="shelfcard">
      <div className="seg">
        {(["shelf", "clipboard"] as const).map((t) => (
          <button key={t} className={tab === t ? "is-on" : ""} onClick={() => set({ shelfTab: t })}>
            {tab === t && <motion.span layoutId="seg-active" className="seg__active" transition={{ type: "spring", stiffness: 520, damping: 38 }} />}
            <span>{t === "shelf" ? "Shelf" : "Clipboard"}</span>
          </button>
        ))}
        <button
          className="seg__clear"
          title={tab === "shelf" ? "Clear the shelf" : "Clear history (pins stay)"}
          onClick={() => (tab === "shelf" ? api.shelfClear() : api.clipboardClear())}
        >
          Clear all
        </button>
      </div>
      {tab === "shelf" ? <ShelfTab /> : <ClipboardTab />}
    </div>
  );
}
