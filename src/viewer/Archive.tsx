// What's in a .zip, .rar, .7z…: look into it without unpacking it by hand.

import { BookOpen, Download, File, Folder, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { api } from "@/lib/backend";
import { bytesOf, change, openInfo, say, type Doc, type Room } from "./store";
import { byName, picturesIn, type Pack } from "./zip";

class ArchiveRoom implements Room {
  exports?: Room["exports"];
  constructor(readonly pack: Pack) {}
  at = "";
}

export async function open(doc: Doc): Promise<Room> {
  const { openPack } = await import("./pages/source");
  if (doc.info.ext === "gz" && !/\.tar\.gz$/i.test(doc.info.name)) {
    // One file, made smaller.
    const { gunzipSync } = await import("fflate");
    const all = gunzipSync(await bytesOf(doc.info));
    const name = doc.info.name.replace(/\.gz$/i, "");
    return new ArchiveRoom({ entries: [{ name, size: all.length }], read: async () => all });
  }
  return new ArchiveRoom(await openPack(doc.info));
}

const weigh = (n: number) => (n < 1024 ? `${n} B` : n < 1 << 20 ? `${Math.round(n / 1024)} KB` : `${(n / (1 << 20)).toFixed(1)} MB`);

export function View({ doc, room }: { doc: Doc; room: ArchiveRoom }) {
  const [at, setAt] = useState(room.at);
  const [q, setQ] = useState("");
  const pictures = useMemo(() => picturesIn(room.pack).length, [room]);
  const { folders, files } = useMemo(() => {
    const all = room.pack.entries;
    if (q) return { folders: [], files: all.filter((e) => e.name.toLowerCase().includes(q.toLowerCase())).slice(0, 500) };
    const inside = all.filter((e) => e.name.startsWith(at));
    const folders = [...new Set(inside.map((e) => e.name.slice(at.length)).filter((n) => n.includes("/")).map((n) => n.split("/")[0]))].sort(byName);
    return { folders, files: inside.filter((e) => !e.name.slice(at.length).includes("/")).sort((a, b) => byName(a.name, b.name)) };
  }, [room, at, q]);
  const go = (to: string) => {
    room.at = to;
    setAt(to);
    setQ("");
  };
  const last = (n: string) => n.split("/").pop()!;
  const get = async (name: string, how: "open" | "save") => {
    try {
      say(how === "open" ? "Opening…" : null, 30_000);
      const b = await room.pack.read(name);
      if (how === "open") {
        await openInfo(await api.fileTemp(last(name), b));
        say(null);
      } else if (await api.saveFile(last(name), b)) say("Saved");
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), 7000);
    }
  };
  const parts = at.split("/").filter(Boolean);
  return (
    <div className="vroom box">
      <div className="box__top">
        <button className="linkbtn" onClick={() => go("")}>
          {doc.info.name}
        </button>
        {parts.map((p, i) => (
          <button key={i} className="linkbtn" onClick={() => go(`${parts.slice(0, i + 1).join("/")}/`)}>
            › {p}
          </button>
        ))}
        <span />
        {pictures > 1 && pictures >= room.pack.entries.length * 0.6 ? (
          <button className="chip chip--go" onClick={() => change(doc.key, { kind: "comic", room: null })}>
            <BookOpen size={12} /> Read its {pictures} pictures as a comic
          </button>
        ) : null}
        <label className="linkbox">
          <Search size={12} />
          <input placeholder="Find in it" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="box__list no-slide">
        {folders.map((f) => (
          <button key={f} className="box__one" onClick={() => go(`${at}${f}/`)}>
            <Folder size={15} color="#c4b5fd" />
            <b>{f}</b>
          </button>
        ))}
        {files.map((f) => (
          <div key={f.name} className="box__one">
            <button onClick={() => get(f.name, "open")}>
              <File size={15} />
              <b>{q ? f.name : last(f.name)}</b>
              <small>{weigh(f.size)}</small>
            </button>
            <button className="icon-btn" title="Save it somewhere" onClick={() => get(f.name, "save")}>
              <Download size={13} />
            </button>
          </div>
        ))}
        {!folders.length && !files.length ? <p>Nothing here</p> : null}
      </div>
    </div>
  );
}
