// Fonts, and everything Ash has no room for: what Windows can show of it, and
// what's inside.

import { AppWindow } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/backend";
import { bytesOf, say, type Doc, type Room } from "./store";

class OtherRoom implements Room {
  picture = "";
  family = "";
  head = new Uint8Array();
  close() {
    if (this.picture) URL.revokeObjectURL(this.picture);
  }
}

export async function open(doc: Doc): Promise<Room> {
  const room = new OtherRoom();
  if (doc.kind === "font") {
    const f = new FontFace(`ash-font-${doc.key}`, (await bytesOf(doc.info)).buffer as ArrayBuffer);
    await f.load().catch(() => {
      throw new Error("This font is damaged.");
    });
    document.fonts.add(f);
    room.family = f.family;
    return room;
  }
  room.head = await bytesOf(doc.info, 0, Math.min(4096, doc.info.size));
  const p = await api.filePicture(doc.info.id).catch(() => null);
  if (p?.byteLength) room.picture = URL.createObjectURL(new Blob([p], { type: "image/png" }));
  return room;
}

const LINE = "The quick brown fox jumps over the lazy dog 0123456789";

export function View({ doc, room }: { doc: Doc; room: OtherRoom }) {
  const [text, setText] = useState(LINE);
  const [size, setSize] = useState(44);
  const [apps, setApps] = useState<{ name: string; id: string }[]>([]);
  useEffect(() => {
    if (!room.family) api.fileApps(doc.info.id).then(setApps).catch(() => {});
  }, [doc.info.id, room]);
  if (room.family)
    return (
      <div className="vroom fonty no-slide">
        <div className="fonty__top">
          <input type="range" min={12} max={140} value={size} aria-label="Size" onChange={(e) => setSize(Number(e.target.value))} />
          <small>{size} px</small>
        </div>
        <textarea style={{ fontFamily: `"${room.family}"`, fontSize: size }} value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
        {[48, 32, 22, 15].map((s) => (
          <p key={s} style={{ fontFamily: `"${room.family}"`, fontSize: s }}>
            {s === 48 ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz" : `${LINE} — ÄÖÜ ß é ñ ! ? & @ € % ( )`}
          </p>
        ))}
      </div>
    );
  const rows = Math.ceil(Math.min(room.head.length, 1024) / 16);
  return (
    <div className="vroom other no-slide">
      {room.picture ? <img src={room.picture} alt="" /> : null}
      <div>
        <b>{doc.info.name}</b>
        <p>{room.picture ? "Windows' own picture of it." : "Ash can't show what's in this kind of file."} An app on this PC may open it fully:</p>
        <div className="other__apps">
          {apps.slice(0, 5).map((a) => (
            <button key={a.id} className="chip" onClick={() => api.fileOpenWith(doc.info.id, a.id).catch((e) => say(String(e)))}>
              <AppWindow size={12} /> {a.name}
            </button>
          ))}
          {apps.length ? null : <small>None that Windows knows of.</small>}
        </div>
        {room.picture ? null : (
          <pre>
            {Array.from({ length: rows }, (_, r) => {
              const b = [...room.head.subarray(r * 16, r * 16 + 16)];
              return `${(r * 16).toString(16).padStart(6, "0")}  ${b.map((x) => x.toString(16).padStart(2, "0")).join(" ").padEnd(47)}  ${b.map((x) => (x > 31 && x < 127 ? String.fromCharCode(x) : "·")).join("")}\n`;
            })}
          </pre>
        )}
      </div>
    </div>
  );
}
