// Lyrics beside the song: timed ones roll along with it, plain ones can be
// scrolled. Not found, or the wrong ones? Search and pick them yourself.

import { MicVocal, Search, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { LyricLine } from "@/bindings/LyricLine";
import type { LyricsHit } from "@/bindings/LyricsHit";
import { api } from "@/lib/backend";
import { trackTime } from "@/lib/format";
import { patchSettings } from "@/overlay/controller";
import { useData } from "@/store/data";

const ROW = 38;
/** A touch early reads better than a touch late. */
const EARLY = 220;

/** Which line is being sung; changes exactly when the next one starts. */
function useLine(lines: LyricLine[]): number {
  const media = useData((s) => s.media);
  const [at, setAt] = useState(-1);
  useEffect(() => {
    let timer: number | undefined;
    const look = () => {
      const pos = media.positionMs + (media.playing ? Math.max(0, Date.now() - media.sampledAt) * media.rate : 0) + EARLY;
      let i = -1;
      while (i + 1 < lines.length && lines[i + 1].atMs <= pos) i++;
      setAt(i);
      const next = lines[i + 1];
      if (media.playing && next) timer = window.setTimeout(look, Math.min(60_000, Math.max(20, (next.atMs - pos) / (media.rate || 1))));
    };
    look();
    return () => window.clearTimeout(timer);
  }, [lines, media]);
  return at;
}

function Rolling({ lines }: { lines: LyricLine[] }) {
  const at = useLine(lines);
  return (
    <motion.div className="lyrics__roll" initial={false} animate={{ y: -Math.max(0, at) * ROW + ROW * 1.3 }} transition={{ type: "spring", stiffness: 130, damping: 22 }}>
      {lines.map((l, i) => {
        const far = Math.abs(i - at);
        return (
          <p key={i} className={i === at ? "is-on" : ""} style={{ opacity: i === at ? 1 : Math.max(0.12, 0.42 - far * 0.1) }}>
            {l.text || "♪"}
          </p>
        );
      })}
    </motion.div>
  );
}

function Finder({ start, onDone }: { start: string; onDone: () => void }) {
  const [q, setQ] = useState(start);
  const [hits, setHits] = useState<LyricsHit[] | null>(null);
  const [state, setState] = useState<"" | "busy" | string>("");
  const run = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!q.trim() || state === "busy") return;
    setState("busy");
    api
      .lyricsSearch(q)
      .then((h) => {
        setHits(h);
        setState("");
      })
      .catch((err) => setState(String(err)));
  };
  const pick = (h: LyricsHit) => {
    setState("busy");
    api.lyricsPick(h.id).then(onDone, (err) => setState(String(err)));
  };
  return (
    <div className="finder">
      <form onSubmit={run}>
        <Search size={13} />
        <input autoFocus value={q} maxLength={120} placeholder="Song and singer" onChange={(e) => setQ(e.target.value)} />
        <button type="button" onClick={onDone} title="Close">
          <X size={13} />
        </button>
      </form>
      <div className="finder__list no-slide">
        {state === "busy" ? <small>Searching…</small> : state ? <small>{state}</small> : hits === null ? <small>Press Enter to search lrclib.net</small> : hits.length === 0 ? <small>Nothing found. Try just the song's name.</small> : null}
        {state === ""
          ? hits?.map((h) => (
              <button key={h.id} onClick={() => pick(h)}>
                <b>{h.title}</b>
                <span>
                  {h.artist} · {trackTime(h.secs * 1000)}
                  {h.synced ? "" : " · not timed"}
                </span>
              </button>
            ))
          : null}
      </div>
    </div>
  );
}

export function Lyrics() {
  const title = useData((s) => s.media.title);
  const artist = useData((s) => s.media.artist);
  const allowed = useData((s) => s.settings?.media.findLyrics ?? true);
  const known = useData((s) => s.lyrics);
  const [finding, setFinding] = useState(false);
  const lyrics = known?.key === `${title}\u0001${artist}` ? known : null;

  useEffect(() => {
    let alive = true;
    setFinding(false);
    api
      .lyrics()
      .then((l) => alive && useData.setState({ lyrics: l }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [title, artist]);

  if (finding) return <Finder start={title.split(/[|([]/)[0].trim()} onDone={() => setFinding(false)} />;
  const lines = lyrics?.lines ?? [];
  if (lines.length === 0) {
    return (
      <div className="lyrics lyrics--none">
        <MicVocal size={18} />
        {!lyrics || lyrics.searching ? (
          <span>Looking for the lyrics…</span>
        ) : allowed ? (
          <>
            <span>No lyrics found for this one.</span>
            <button className="bbtn bbtn--white" onClick={() => setFinding(true)}>
              <Search size={12} /> Search myself
            </button>
          </>
        ) : (
          <>
            <button
              className="bbtn bbtn--white"
              onClick={() => {
                patchSettings((s) => void (s.media.findLyrics = true));
                // Saved first, then looked up.
                window.setTimeout(() => api.lyrics(true).then((l) => useData.setState({ lyrics: l })), 250);
              }}
            >
              Show lyrics
            </button>
            <small>Looks songs up on lrclib.net (sends the title and artist)</small>
          </>
        )}
      </div>
    );
  }
  return (
    <div className="lyrics-pos">
      {lyrics?.synced ? (
        <div className="lyrics">
          <Rolling lines={lines} />
        </div>
      ) : (
        <div className="lyrics lyrics--plain no-slide" key={lyrics?.key}>
          {lines.map((l, i) => (
            <p key={i}>{l.text}</p>
          ))}
        </div>
      )}
      {allowed ? (
        <button className="lyrics__find" onClick={() => setFinding(true)} title="Wrong lyrics? Search for others">
          <Search size={12} />
        </button>
      ) : null}
    </div>
  );
}
