// Clips: what you copied, as cards you can flick through. Click one to copy
// it again; pin the ones to keep.

import { Check, Clipboard, File, FileText, Image, Link2, Palette, Pin, Trash2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import type { ClipItem } from "@/bindings/ClipItem";
import { api } from "@/lib/backend";
import { ago } from "@/lib/format";
import { touch } from "@/lib/springs";
import { useData } from "@/store/data";
import { useList } from "../ui/hooks";

const KIND = { text: ["Text", FileText], link: ["Link", Link2], color: ["Colour", Palette], image: ["Image", Image], files: ["Files", File] } as const;

function Clip({ item, i }: { item: ClipItem; i: number }) {
  const [copied, setCopied] = useState(false);
  const [label, Icon] = KIND[item.kind];
  return (
    <motion.div
      layout
      className={`clipc${item.pinned ? " is-pinned" : ""}`}
      initial={{ opacity: 0, x: 40, rotate: 3 }}
      animate={{ opacity: 1, x: 0, rotate: 0, transition: { type: "spring", stiffness: 340, damping: 28, delay: Math.min(i, 6) * 0.025 } }}
      exit={{ opacity: 0, y: 30, scale: 0.8 }}
      whileHover={{ y: -5, scale: 1.02, transition: touch }}
      whileTap={{ scale: 0.96 }}
      onClick={async () => {
        if (!(await api.clipboardCopy(item.id))) return;
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1100);
      }}
      title={item.sourceApp ? `From ${item.sourceApp.replace(/\.exe$/i, "")} · click to copy` : "Click to copy"}
    >
      <header>
        <Icon size={11} /> {label}
        <small>{ago(item.createdAt).replace(" ago", "")}</small>
      </header>
      {item.kind === "color" && item.color ? (
        <div className="clipc__color" style={{ background: item.color }}>
          {item.color}
        </div>
      ) : item.thumb ? (
        <img src={item.thumb} alt="" draggable={false} />
      ) : (
        <p className={item.kind === "link" ? "is-link" : /[{};=<>]/.test(item.preview) ? "is-code" : item.preview.length < 40 ? "is-big" : ""}>{item.kind === "link" ? item.preview.replace(/^https?:\/\/(www\.)?/, "") : item.preview}</p>
      )}
      <footer onClick={(e) => e.stopPropagation()}>
        <button title={item.pinned ? "Unpin" : "Pin"} className={item.pinned ? "is-on" : ""} onClick={() => api.clipboardPin(item.id, !item.pinned)}>
          <Pin size={11} />
        </button>
        <button title="Delete" onClick={() => api.clipboardDelete(item.id)}>
          <Trash2 size={11} />
        </button>
      </footer>
      <AnimatePresence>
        {copied ? (
          <motion.span className="clipc__ok" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.i initial={{ scale: 0.3 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 600, damping: 16 }}>
              <Check size={20} strokeWidth={3} />
            </motion.i>
          </motion.span>
        ) : null}
      </AnimatePresence>
    </motion.div>
  );
}

export function ClipsCard() {
  const items = useList(api.clipboardList, useData((s) => s.clipVersion));
  if (!items) return null;
  if (items.length === 0) {
    return (
      <div className="empty">
        <Clipboard size={22} />
        <span>Things you copy show up here. They stay on this PC, and passwords from password managers are skipped.</span>
      </div>
    );
  }
  return (
    <div className="clipsc">
      <div className="cardhead">
        <b>Clipboard</b>
        <small>{items.length === 1 ? "1 item" : `${items.length} items`}</small>
        <button className="linkbtn" title="Pinned ones stay" onClick={() => api.clipboardClear()}>
          Clear
        </button>
      </div>
      <div
        className="clipsc__row hscroll"
        onWheel={(e) => {
          if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY;
        }}
      >
        <AnimatePresence initial>{items.slice(0, 40).map((c, i) => <Clip key={c.id} item={c} i={i} />)}</AnimatePresence>
      </div>
    </div>
  );
}
